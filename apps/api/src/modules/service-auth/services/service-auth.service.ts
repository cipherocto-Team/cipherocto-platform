import { randomBytes } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import {
  findApplication,
  findServiceAccessToken,
  findServiceClientByClientId,
  findServiceClientForRevocation,
  findServiceClients,
  createServiceAccessToken,
  createServiceClient as persistServiceClient,
  revokeServiceAccessTokens,
  revokeServiceClient as persistClientRevocation,
} from "../repositories/service-auth.repository.js";
import {
  hashSecret,
  isServiceScope,
  matchesSecret,
  parseBearerToken,
} from "../policies/service-auth.policy.js";
import {
  type ClientListQuery,
  type CreateServiceClientInput,
  type IssueTokenInput,
  type ServiceScope,
} from "../schemas/service-auth.schema.js";
import type { ServiceAuthorization } from "../types/service-auth.types.js";
import { getBillingAccountAccess } from "../../billing-accounts/index.js";
import { isUniqueConstraintError } from "../../../common/errors/unique-constraint.js";
import { paginate } from "../../../common/pagination/paginate.js";
import { withAuditLog } from "../../audit-logs/index.js";

const SERVICE_TOKEN_TTL_SECONDS = 15 * 60;

export const createAdminServiceClient = async (
  actorUserId: string,
  productId: string,
  applicationId: string,
  input: CreateServiceClientInput,
) => {
  const application = await findApplication(productId, applicationId);
  if (!application) {
    return { kind: "application_not_found" as const };
  }
  if (
    application.status !== "ACTIVE" ||
    application.product.status !== "ACTIVE"
  ) {
    return { kind: "inactive_application" as const };
  }

  const clientId = `co_client_${randomBytes(18).toString("base64url")}`;
  const clientSecret = `co_secret_${randomBytes(32).toString("base64url")}`;
  try {
    const serviceClient = await withAuditLog(
      (db) =>
        persistServiceClient(
          application.id,
          clientId,
          hashSecret(clientSecret),
          input,
          db,
        ),
      (result) => ({
        actorUserId,
        action: "service_client.created",
        targetType: "service_client",
        targetId: result.id,
        metadata: { scopes: input.scopes },
      }),
    );
    return { kind: "created" as const, serviceClient, clientSecret };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};

export const listAdminServiceClients = async (
  productId: string,
  applicationId: string,
  query: ClientListQuery,
) => {
  const application = await findApplication(productId, applicationId);
  if (!application) {
    return { kind: "application_not_found" as const };
  }
  const clients = await findServiceClients(
    application.id,
    query.cursor,
    query.pageSize + 1,
  );
  const { items, pagination } = paginate(
    clients,
    query.pageSize,
    (item) => item.id,
  );
  return {
    kind: "listed" as const,
    serviceClients: items,
    pagination,
  };
};

export const revokeAdminServiceClient = async (
  actorUserId: string,
  productId: string,
  applicationId: string,
  serviceClientId: string,
) => {
  const client = await findServiceClientForRevocation(
    productId,
    applicationId,
    serviceClientId,
  );
  if (!client) {
    return { kind: "service_client_not_found" as const };
  }
  if (client.revokedAt) {
    return {
      kind: "revoked" as const,
      serviceClient: { id: client.id, revokedAt: client.revokedAt },
    };
  }
  const updated = await withAuditLog(
    (db) => persistClientRevocation(client.id, new Date(), db),
    () => ({
      actorUserId,
      action: "service_client.revoked",
      targetType: "service_client",
      targetId: client.id,
    }),
  );
  return {
    kind: "revoked" as const,
    serviceClient: { id: client.id, revokedAt: updated.revokedAt },
  };
};

export const issueServiceToken = async (input: IssueTokenInput) => {
  const client = await findServiceClientByClientId(input.clientId);
  if (
    !matchesSecret(input.clientSecret, client?.secretHash ?? null) ||
    !client ||
    client.revokedAt ||
    client.application.status !== "ACTIVE" ||
    client.application.product.status !== "ACTIVE"
  ) {
    return { kind: "invalid_client" as const };
  }

  const clientScopes: ServiceScope[] = client.scopes
    .map(({ scope }) => scope)
    .filter(isServiceScope)
    .sort();
  const requestedScopes: ServiceScope[] = [
    ...(input.scopes ?? clientScopes),
  ].sort();
  if (requestedScopes.some((scope) => !clientScopes.includes(scope))) {
    return { kind: "invalid_scope" as const };
  }

  const token = `co_token_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(
    Date.now() + SERVICE_TOKEN_TTL_SECONDS * 1_000,
  );
  await createServiceAccessToken(
    client.id,
    hashSecret(token),
    requestedScopes,
    expiresAt,
  );
  return {
    kind: "issued" as const,
    accessToken: token,
    expiresIn: SERVICE_TOKEN_TTL_SECONDS,
    scopes: requestedScopes,
  };
};

export const revokeServiceToken = async (authorization: string | undefined) => {
  const token = parseBearerToken(authorization);
  if (!token) {
    return { kind: "invalid_service_token" as const };
  }
  await revokeServiceAccessTokens(hashSecret(token), new Date());
  return { kind: "revoked" as const };
};

export const authorizeServiceToken = async (
  authorization: string | undefined,
  requiredScope: ServiceScope,
  requestedProductKey: string,
): Promise<ServiceAuthorization> => {
  const token = parseBearerToken(authorization);
  if (!token) {
    return { statusCode: 401, error: "invalid_service_token" };
  }
  const accessToken = await findServiceAccessToken(hashSecret(token));
  const now = new Date();
  if (
    !accessToken ||
    accessToken.revokedAt ||
    accessToken.expiresAt <= now ||
    accessToken.serviceClient.revokedAt ||
    accessToken.serviceClient.application.status !== "ACTIVE" ||
    accessToken.serviceClient.application.product.status !== "ACTIVE"
  ) {
    return { statusCode: 401, error: "invalid_service_token" };
  }
  if (
    !accessToken.scopes.includes(requiredScope) ||
    !accessToken.serviceClient.scopes.some(
      ({ scope }) => scope === requiredScope,
    )
  ) {
    return { statusCode: 403, error: "insufficient_scope" };
  }
  if (
    accessToken.serviceClient.application.product.key !== requestedProductKey
  ) {
    return { statusCode: 403, error: "product_scope_mismatch" };
  }
  return {
    serviceClientId: accessToken.serviceClient.id,
    productKey: accessToken.serviceClient.application.product.key,
  };
};

export const authorizeBillingAccountRequest = async (
  request: FastifyRequest,
  billingAccountId: string,
  productKey: string,
  requiredScope: ServiceScope,
) => {
  if (request.headers.authorization !== undefined) {
    const serviceAuthorization = await authorizeServiceToken(
      request.headers.authorization,
      requiredScope,
      productKey,
    );
    if ("statusCode" in serviceAuthorization) {
      return serviceAuthorization;
    }
    return { billingAccountId };
  }
  const userId = await getUserId(request);
  if (!userId) {
    return { statusCode: 401 as const, error: "unauthorized" };
  }
  // Any member may check entitlements; usage stays with billing readers.
  return getBillingAccountAccess(
    userId,
    billingAccountId,
    requiredScope === "entitlements:read" ? "use" : "read",
  );
};

