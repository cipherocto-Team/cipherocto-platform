import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";
import { requirePlatformAdmin } from "../../../common/middleware/platform-admin.js";
import {
  getBillingAccountAccess,
  replyForAccessError,
} from "../../billing-accounts/index.js";
import { billingAccountParamsSchema } from "../schemas/entitlement.schema.js";
import {
  createGrantSchema,
  grantListQuerySchema,
  grantParamsSchema,
  startTrialSchema,
} from "../schemas/grant.schema.js";
import {
  createAdminGrant,
  listAdminGrants,
  revokeAdminGrant,
  startTrial,
} from "../services/grant.service.js";

export const createGrantControllers = (
  platformAdminEmails: ReadonlySet<string>,
) => ({
  startTrial: async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const parsedParams = billingAccountParamsSchema.safeParse(request.params);
    const parsedBody = startTrialSchema.safeParse(request.body);
    if (!parsedParams.success || !parsedBody.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
      ]);
    }
    const access = await getBillingAccountAccess(
      userId,
      parsedParams.data.billingAccountId,
      "manage",
    );
    if (!("billingAccountId" in access)) {
      return replyForAccessError(reply, access);
    }
    const result = await startTrial(userId, access, parsedBody.data.planId);
    if (result.kind === "plan_not_found") {
      return reply.code(404).send({ error: result.kind });
    }
    if (result.kind !== "created") {
      return reply.code(409).send({ error: result.kind });
    }
    return reply.code(201).send({ trial: result.grant });
  },

  createGrant: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }
    const parsedParams = billingAccountParamsSchema.safeParse(request.params);
    const parsedBody = createGrantSchema.safeParse(request.body);
    if (!parsedParams.success || !parsedBody.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
      ]);
    }
    const result = await createAdminGrant(
      actorUserId,
      parsedParams.data.billingAccountId,
      parsedBody.data,
    );
    if (result.kind === "boolean_feature_cannot_have_limit") {
      return reply.code(400).send({ error: result.kind });
    }
    if (result.kind !== "created") {
      return reply.code(404).send({ error: result.kind });
    }
    return reply.code(201).send({ grant: result.grant });
  },

  listGrants: async (request: FastifyRequest, reply: FastifyReply) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }
    const parsedParams = billingAccountParamsSchema.safeParse(request.params);
    const parsedQuery = grantListQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ]);
    }
    return listAdminGrants(
      parsedParams.data.billingAccountId,
      parsedQuery.data,
    );
  },

  revokeGrant: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }
    const parsedParams = grantParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const result = await revokeAdminGrant(
      actorUserId,
      parsedParams.data.billingAccountId,
      parsedParams.data.grantId,
    );
    if (result.kind !== "revoked") {
      return reply.code(404).send({ error: result.kind });
    }
    return reply.code(204).send();
  },
});
