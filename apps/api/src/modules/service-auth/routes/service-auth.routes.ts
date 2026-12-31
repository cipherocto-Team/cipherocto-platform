import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../../../infrastructure/database/prisma.js";
import { requirePlatformAdmin } from "../../../common/middleware/platform-admin.js";
import {
  getBillingAccountAccess,
} from "../../subscriptions/index.js";
import { getUserId } from "../../../common/auth/session.js";

const SERVICE_SCOPES = [
  "entitlements:read",
  "usage:read",
  "usage:write",
] as const;
const SERVICE_TOKEN_TTL_SECONDS = 15 * 60;
const serviceScopeSchema = z.enum(SERVICE_SCOPES);
const applicationParamsSchema = z.object({
  productId: z.string().uuid(),
  applicationId: z.string().uuid(),
});
const serviceClientParamsSchema = applicationParamsSchema.extend({
  serviceClientId: z.string().uuid(),
});
const clientListQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
const createServiceClientSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    scopes: z
      .array(serviceScopeSchema)
      .min(1)
      .max(SERVICE_SCOPES.length)
      .refine((scopes) => new Set(scopes).size === scopes.length),
  })
  .strict();
const issueTokenSchema = z
  .object({
    clientId: z.string().min(1).max(80),
    clientSecret: z.string().min(1).max(120),
    scopes: z
      .array(serviceScopeSchema)
      .min(1)
      .max(SERVICE_SCOPES.length)
      .refine((scopes) => new Set(scopes).size === scopes.length)
      .optional(),
  })
  .strict();

const hashSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex");

const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

type ServiceAuthorization =
  | { statusCode: 401 | 403; error: string }
  | { serviceClientId: string; productKey: string };

export const authorizeServiceToken = async (
  request: FastifyRequest,
  requiredScope: (typeof SERVICE_SCOPES)[number],
  requestedProductKey: string,
): Promise<ServiceAuthorization> => {
  const authorization = request.headers.authorization;
  const match =
    typeof authorization === "string"
      ? /^Bearer\s+(\S+)$/i.exec(authorization)
      : null;
  if (!match) {
    return { statusCode: 401, error: "invalid_service_token" };
  }

  const token = match[1];
  if (!token) {
    return { statusCode: 401, error: "invalid_service_token" };
  }
  const accessToken = await prisma.serviceAccessToken.findUnique({
    where: { tokenHash: hashSecret(token) },
    select: {
      expiresAt: true,
      revokedAt: true,
      scopes: true,
      serviceClient: {
        select: {
          id: true,
          revokedAt: true,
          scopes: { select: { scope: true } },
          application: {
            select: {
              status: true,
              product: { select: { key: true, status: true } },
            },
          },
        },
      },
    },
  });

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
  requiredScope: (typeof SERVICE_SCOPES)[number],
) => {
  if (request.headers.authorization !== undefined) {
    const serviceAuthorization = await authorizeServiceToken(
      request,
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

  return getBillingAccountAccess(userId, billingAccountId, "read");
};

export const registerServiceAuthRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
): void => {
  app.post(
    "/api/v1/admin/products/:productId/applications/:applicationId/service-clients",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = applicationParamsSchema.safeParse(request.params);
      const parsedBody = createServiceClientSchema.safeParse(request.body);
      if (!parsedParams.success || !parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedBody.success ? [] : parsedBody.error.issues),
          ],
        });
      }

      const application = await prisma.application.findFirst({
        where: {
          id: parsedParams.data.applicationId,
          productId: parsedParams.data.productId,
        },
        select: {
          id: true,
          status: true,
          product: { select: { status: true } },
        },
      });
      if (!application) {
        return reply.code(404).send({ error: "application_not_found" });
      }
      if (
        application.status !== "ACTIVE" ||
        application.product.status !== "ACTIVE"
      ) {
        return reply
          .code(409)
          .send({ error: "service_client_requires_active_application" });
      }

      const clientId = `co_client_${randomBytes(18).toString("base64url")}`;
      const clientSecret = `co_secret_${randomBytes(32).toString("base64url")}`;
      try {
        const serviceClient = await prisma.serviceClient.create({
          data: {
            applicationId: application.id,
            clientId,
            name: parsedBody.data.name,
            secretHash: hashSecret(clientSecret),
            scopes: {
              create: parsedBody.data.scopes.map((scope) => ({ scope })),
            },
          },
          select: {
            id: true,
            clientId: true,
            name: true,
            createdAt: true,
            scopes: { select: { scope: true }, orderBy: { scope: "asc" } },
          },
        });
        return reply.code(201).send({ serviceClient, clientSecret });
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }
        return reply.code(409).send({ error: "service_client_already_exists" });
      }
    },
  );

  app.get(
    "/api/v1/admin/products/:productId/applications/:applicationId/service-clients",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = applicationParamsSchema.safeParse(request.params);
      const parsedQuery = clientListQuerySchema.safeParse(request.query);
      if (!parsedParams.success || !parsedQuery.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedQuery.success ? [] : parsedQuery.error.issues),
          ],
        });
      }
      const application = await prisma.application.findFirst({
        where: {
          id: parsedParams.data.applicationId,
          productId: parsedParams.data.productId,
        },
        select: { id: true },
      });
      if (!application) {
        return reply.code(404).send({ error: "application_not_found" });
      }

      const serviceClients = await prisma.serviceClient.findMany({
        where: {
          applicationId: application.id,
          ...(parsedQuery.data.cursor
            ? { id: { gt: parsedQuery.data.cursor } }
            : {}),
        },
        select: {
          id: true,
          clientId: true,
          name: true,
          revokedAt: true,
          createdAt: true,
          scopes: { select: { scope: true }, orderBy: { scope: "asc" } },
        },
        orderBy: { id: "asc" },
        take: parsedQuery.data.pageSize + 1,
      });
      const hasMore = serviceClients.length > parsedQuery.data.pageSize;
      const pageServiceClients = serviceClients.slice(
        0,
        parsedQuery.data.pageSize,
      );
      return {
        serviceClients: pageServiceClients,
        pagination: {
          pageSize: parsedQuery.data.pageSize,
          nextCursor: hasMore
            ? pageServiceClients[pageServiceClients.length - 1]?.id
            : null,
        },
      };
    },
  );

  app.post(
    "/api/v1/admin/products/:productId/applications/:applicationId/service-clients/:serviceClientId/revoke",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = serviceClientParamsSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }

      const serviceClient = await prisma.serviceClient.findFirst({
        where: {
          id: parsedParams.data.serviceClientId,
          applicationId: parsedParams.data.applicationId,
          application: { productId: parsedParams.data.productId },
        },
        select: { id: true, revokedAt: true },
      });
      if (!serviceClient) {
        return reply.code(404).send({ error: "service_client_not_found" });
      }
      if (serviceClient.revokedAt) {
        return {
          serviceClient: {
            id: serviceClient.id,
            revokedAt: serviceClient.revokedAt,
          },
        };
      }
      const revokedClient = await prisma.serviceClient.update({
        where: { id: serviceClient.id },
        data: { revokedAt: new Date() },
        select: { revokedAt: true },
      });
      return {
        serviceClient: {
          id: serviceClient.id,
          revokedAt: revokedClient.revokedAt,
        },
      };
    },
  );

  app.post("/api/v1/auth/service-token", async (request, reply) => {
    const parsedBody = issueTokenSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedBody.error.issues,
      });
    }

    const client = await prisma.serviceClient.findUnique({
      where: { clientId: parsedBody.data.clientId },
      select: {
        id: true,
        secretHash: true,
        revokedAt: true,
        scopes: { select: { scope: true } },
        application: {
          select: {
            status: true,
            product: { select: { status: true } },
          },
        },
      },
    });
    const candidateHash = hashSecret(parsedBody.data.clientSecret);
    const expectedHash = client?.secretHash ?? "0".repeat(64);
    const secretIsValid = timingSafeEqual(
      Buffer.from(candidateHash, "hex"),
      Buffer.from(expectedHash, "hex"),
    );
    if (
      !client ||
      !secretIsValid ||
      client.revokedAt ||
      client.application.status !== "ACTIVE" ||
      client.application.product.status !== "ACTIVE"
    ) {
      return reply.code(401).send({ error: "invalid_client" });
    }

    const clientScopes = client.scopes.map(({ scope }) => scope).sort();
    const requestedScopes = [...(parsedBody.data.scopes ?? clientScopes)].sort();
    if (requestedScopes.some((scope) => !clientScopes.includes(scope))) {
      return reply.code(400).send({ error: "invalid_scope" });
    }

    const token = `co_token_${randomBytes(32).toString("base64url")}`;
    const expiresAt = new Date(
      Date.now() + SERVICE_TOKEN_TTL_SECONDS * 1_000,
    );
    await prisma.serviceAccessToken.create({
      data: {
        serviceClientId: client.id,
        tokenHash: hashSecret(token),
        scopes: requestedScopes,
        expiresAt,
      },
    });
    return {
      accessToken: token,
      tokenType: "Bearer",
      expiresIn: SERVICE_TOKEN_TTL_SECONDS,
      scopes: requestedScopes,
    };
  });

  app.post("/api/v1/auth/service-token/revoke", async (request, reply) => {
    const authorization = request.headers.authorization;
    const match =
      typeof authorization === "string"
        ? /^Bearer\s+(\S+)$/i.exec(authorization)
        : null;
    if (!match?.[1]) {
      return reply.code(400).send({ error: "invalid_service_token" });
    }

    await prisma.serviceAccessToken.updateMany({
      where: { tokenHash: hashSecret(match[1]), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return reply.code(204).send();
  });
};
