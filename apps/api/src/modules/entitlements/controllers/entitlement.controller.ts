import type { FastifyReply, FastifyRequest } from "fastify";
import { requirePlatformAdmin } from "../../../common/middleware/platform-admin.js";
import {
  billingAccountParamsSchema,
  createFeatureSchema,
  entitlementListQuerySchema,
  featureListQuerySchema,
  planFeatureParamsSchema,
  planFeatureSchema,
  planParamsSchema,
  productParamsSchema,
} from "../schemas/entitlement.schema.js";
import {
  createProductFeature,
  getBillingAccountEntitlements,
  listPlanFeatures,
  listProductFeatures,
  removePlanFeature,
  setPlanFeature,
} from "../services/entitlement.service.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";

export const createEntitlementControllers = (
  platformAdminEmails: ReadonlySet<string>,
) => ({
  listProductFeatures: async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }
    const parsedParams = productParamsSchema.safeParse(request.params);
    const parsedQuery = featureListQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ]);
    }
    const result = await listProductFeatures(
      parsedParams.data.productId,
      parsedQuery.data,
    );
    if (result.kind === "product_not_found") {
      return reply.code(404).send({ error: "product_not_found" });
    }
    return { features: result.features, pagination: result.pagination };
  },

  createFeature: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }
    const parsedParams = productParamsSchema.safeParse(request.params);
    const parsedBody = createFeatureSchema.safeParse(request.body);
    if (!parsedParams.success || !parsedBody.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
      ]);
    }
    const result = await createProductFeature(
      actorUserId,
      parsedParams.data.productId,
      parsedBody.data,
    );
    if (result.kind === "product_not_found") {
      return reply.code(404).send({ error: "product_not_found" });
    }
    if (result.kind === "product_retired") {
      return reply.code(409).send({ error: "product_retired" });
    }
    if (result.kind === "duplicate") {
      return reply.code(409).send({ error: "feature_key_already_exists" });
    }
    return reply.code(201).send({ feature: result.feature });
  },

  listPlanFeatures: async (request: FastifyRequest, reply: FastifyReply) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }
    const parsedParams = planParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const result = await listPlanFeatures(
      parsedParams.data.productId,
      parsedParams.data.planId,
    );
    if (result.kind === "plan_not_found") {
      return reply.code(404).send({ error: "plan_not_found" });
    }
    return { features: result.features };
  },

  setPlanFeature: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }
    const parsedParams = planFeatureParamsSchema.safeParse(request.params);
    const parsedBody = planFeatureSchema.safeParse(request.body);
    if (!parsedParams.success || !parsedBody.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
      ]);
    }
    const result = await setPlanFeature(
      actorUserId,
      parsedParams.data.productId,
      parsedParams.data.planId,
      parsedParams.data.featureId,
      parsedBody.data,
    );
    if (result.kind === "plan_not_found") {
      return reply.code(404).send({ error: "plan_not_found" });
    }
    if (result.kind === "feature_not_found") {
      return reply.code(404).send({ error: "feature_not_found" });
    }
    if (result.kind === "plan_retired") {
      return reply.code(409).send({ error: "plan_retired" });
    }
    if (result.kind === "boolean_feature_cannot_have_limit") {
      return reply
        .code(400)
        .send({ error: "boolean_feature_cannot_have_limit" });
    }
    return { feature: result.feature, limitValue: result.limitValue };
  },

  removePlanFeature: async (request: FastifyRequest, reply: FastifyReply) => {
    const actorUserId = await requirePlatformAdmin(
      request,
      reply,
      platformAdminEmails,
    );
    if (!actorUserId) {
      return;
    }
    const parsedParams = planFeatureParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const result = await removePlanFeature(
      actorUserId,
      parsedParams.data.productId,
      parsedParams.data.planId,
      parsedParams.data.featureId,
    );
    if (result.kind === "plan_not_found") {
      return reply.code(404).send({ error: "plan_not_found" });
    }
    if (result.kind === "plan_retired") {
      return reply.code(409).send({ error: "plan_retired" });
    }
    if (result.kind === "plan_feature_not_found") {
      return reply.code(404).send({ error: "plan_feature_not_found" });
    }
    return reply.code(204).send();
  },

  listBillingAccountEntitlements: async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const parsedParams = billingAccountParamsSchema.safeParse(request.params);
    const parsedQuery = entitlementListQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ]);
    }
    const result = await getBillingAccountEntitlements(
      request,
      parsedParams.data.billingAccountId,
      parsedQuery.data,
    );
    if (result.kind === "access_denied") {
      return reply.code(result.statusCode).send({ error: result.error });
    }
    if (result.kind === "product_not_found") {
      return reply.code(404).send({ error: "product_not_found" });
    }
    return {
      productKey: result.productKey,
      entitlements: result.entitlements,
      pagination: result.pagination,
    };
  },
});
