import type { FastifyReply, FastifyRequest } from "fastify";
import { requirePlatformAdmin } from "../../../common/middleware/platform-admin.js";
import {
  applicationParamsSchema,
  clientListQuerySchema,
  createServiceClientSchema,
  issueTokenSchema,
  serviceClientParamsSchema,
} from "../schemas/service-auth.schema.js";
import {
  createAdminServiceClient,
  issueServiceToken,
  listAdminServiceClients,
  revokeAdminServiceClient,
  revokeServiceToken,
} from "../services/service-auth.service.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";

export const createServiceAuthControllers = (
  platformAdminEmails: ReadonlySet<string>,
) => ({
  createServiceClient: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }
    const parsedParams = applicationParamsSchema.safeParse(request.params);
    const parsedBody = createServiceClientSchema.safeParse(request.body);
    if (!parsedParams.success || !parsedBody.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
      ]);
    }
    const result = await createAdminServiceClient(
      actorUserId,
      parsedParams.data.productId,
      parsedParams.data.applicationId,
      parsedBody.data,
    );
    if (result.kind === "application_not_found") {
      return reply.code(404).send({ error: "application_not_found" });
    }
    if (result.kind === "inactive_application") {
      return reply
        .code(409)
        .send({ error: "service_client_requires_active_application" });
    }
    if (result.kind === "duplicate") {
      return reply.code(409).send({ error: "service_client_already_exists" });
    }
    return reply
      .code(201)
      .send({ serviceClient: result.serviceClient, clientSecret: result.clientSecret });
  },

  listServiceClients: async (request: FastifyRequest, reply: FastifyReply) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }
    const parsedParams = applicationParamsSchema.safeParse(request.params);
    const parsedQuery = clientListQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ]);
    }
    const result = await listAdminServiceClients(
      parsedParams.data.productId,
      parsedParams.data.applicationId,
      parsedQuery.data,
    );
    if (result.kind === "application_not_found") {
      return reply.code(404).send({ error: "application_not_found" });
    }
    return {
      serviceClients: result.serviceClients,
      pagination: result.pagination,
    };
  },

  revokeServiceClient: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }
    const parsedParams = serviceClientParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const result = await revokeAdminServiceClient(
      actorUserId,
      parsedParams.data.productId,
      parsedParams.data.applicationId,
      parsedParams.data.serviceClientId,
    );
    if (result.kind === "service_client_not_found") {
      return reply.code(404).send({ error: "service_client_not_found" });
    }
    return { serviceClient: result.serviceClient };
  },

  issueToken: async (request: FastifyRequest, reply: FastifyReply) => {
    const parsedBody = issueTokenSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return invalidRequest(reply, parsedBody.error.issues);
    }
    const result = await issueServiceToken(parsedBody.data);
    if (result.kind === "invalid_client") {
      return reply.code(401).send({ error: "invalid_client" });
    }
    if (result.kind === "invalid_scope") {
      return reply.code(400).send({ error: "invalid_scope" });
    }
    return {
      accessToken: result.accessToken,
      tokenType: "Bearer",
      expiresIn: result.expiresIn,
      scopes: result.scopes,
    };
  },

  revokeToken: async (request: FastifyRequest, reply: FastifyReply) => {
    const result = await revokeServiceToken(request.headers.authorization);
    if (result.kind === "invalid_service_token") {
      return reply.code(400).send({ error: "invalid_service_token" });
    }
    return reply.code(204).send();
  },
});
