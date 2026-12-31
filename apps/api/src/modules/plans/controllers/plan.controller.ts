import type { FastifyReply, FastifyRequest } from "fastify";
import { requirePlatformAdmin } from "../../../common/middleware/platform-admin.js";
import {
  createPlanSchema,
  planListQuerySchema,
  planParamsSchema,
  productParamsSchema,
  publicProductParamsSchema,
  updatePlanSchema,
} from "../schemas/plan.schema.js";
import {
  createAdminPlan,
  getAdminPlans,
  getPublicPlans,
  updateAdminPlan,
} from "../services/plan.service.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";

export const createPlanControllers = (
  platformAdminEmails: ReadonlySet<string>,
) => ({
  listPublicPlans: async (request: FastifyRequest, reply: FastifyReply) => {
    const parsedParams = publicProductParamsSchema.safeParse(request.params);
    const parsedQuery = planListQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ]);
    }

    const result = await getPublicPlans(
      parsedParams.data.productKey,
      parsedQuery.data,
    );
    if (result.kind === "product_not_found") {
      return reply.code(404).send({ error: "product_not_found" });
    }
    return { plans: result.plans, pagination: result.pagination };
  },

  listAdminPlans: async (request: FastifyRequest, reply: FastifyReply) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }

    const parsedParams = productParamsSchema.safeParse(request.params);
    const parsedQuery = planListQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ]);
    }

    const result = await getAdminPlans(
      parsedParams.data.productId,
      parsedQuery.data,
    );
    if (result.kind === "product_not_found") {
      return reply.code(404).send({ error: "product_not_found" });
    }
    return { plans: result.plans, pagination: result.pagination };
  },

  createPlan: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }

    const parsedParams = productParamsSchema.safeParse(request.params);
    const parsedBody = createPlanSchema.safeParse(request.body);
    if (!parsedParams.success || !parsedBody.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
      ]);
    }

    const result = await createAdminPlan(
      actorUserId,
      parsedParams.data.productId,
      parsedBody.data,
    );
    if (result.kind === "product_not_found") {
      return reply.code(404).send({ error: "product_not_found" });
    }
    if (result.kind === "duplicate") {
      return reply.code(409).send({ error: "plan_key_already_exists" });
    }
    return reply.code(201).send({ plan: result.plan });
  },

  updatePlan: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }

    const parsedParams = planParamsSchema.safeParse(request.params);
    const parsedBody = updatePlanSchema.safeParse(request.body);
    if (!parsedParams.success || !parsedBody.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
      ]);
    }

    const result = await updateAdminPlan(
      actorUserId,
      parsedParams.data.productId,
      parsedParams.data.planId,
      parsedBody.data,
    );
    if (result.kind === "plan_not_found") {
      return reply.code(404).send({ error: "plan_not_found" });
    }
    if (result.kind === "conflict") {
      return reply.code(409).send({ error: result.error });
    }
    if (result.kind === "product_not_active") {
      return reply.code(409).send({ error: "product_not_active" });
    }
    if (result.kind === "duplicate") {
      return reply.code(409).send({ error: "plan_key_already_exists" });
    }
    return { plan: result.plan };
  },
});
