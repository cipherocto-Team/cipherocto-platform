import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import type { BillingAccountAccess } from "../types/subscription.types.js";
import {
  billingAccountParamsSchema,
  createSubscriptionSchema,
  emptyBodySchema,
  idempotencyKeySchema,
  listSubscriptionsQuerySchema,
  subscriptionParamsSchema,
} from "../schemas/subscription.schema.js";
import {
  cancelBillingAccountSubscription,
  createBillingAccountSubscription,
  listBillingAccountSubscriptions,
} from "../services/subscription.service.js";

const invalidRequest = (reply: FastifyReply, issues: unknown[]) =>
  reply.code(400).send({ error: "invalid_request", issues });

export const replyForAccessError = (
  reply: FastifyReply,
  access: Extract<BillingAccountAccess, { statusCode: 403 | 404 }>,
) => reply.code(access.statusCode).send({ error: access.error });

export const createSubscriptionControllers = () => ({
  listSubscriptions: async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const parsedParams = billingAccountParamsSchema.safeParse(request.params);
    const parsedQuery = listSubscriptionsQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ]);
    }
    const result = await listBillingAccountSubscriptions(
      userId,
      parsedParams.data.billingAccountId,
      parsedQuery.data,
    );
    if (result.kind === "access_denied") {
      return replyForAccessError(reply, result.access);
    }
    return {
      subscriptions: result.subscriptions,
      pagination: result.pagination,
    };
  },

  createSubscription: async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const parsedParams = billingAccountParamsSchema.safeParse(request.params);
    const parsedBody = createSubscriptionSchema.safeParse(request.body);
    const parsedIdempotencyKey = idempotencyKeySchema.safeParse(
      request.headers["idempotency-key"],
    );
    if (
      !parsedParams.success ||
      !parsedBody.success ||
      !parsedIdempotencyKey.success
    ) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedBody.success ? [] : parsedBody.error.issues),
        ...(parsedIdempotencyKey.success
          ? []
          : parsedIdempotencyKey.error.issues),
      ]);
    }

    const result = await createBillingAccountSubscription(
      userId,
      parsedParams.data.billingAccountId,
      parsedBody.data,
      parsedIdempotencyKey.data,
    );
    if (result.kind === "access_denied") {
      return replyForAccessError(reply, result.access);
    }
    if (result.kind === "idempotency_key_reused") {
      return reply.code(409).send({ error: "idempotency_key_reused" });
    }
    if (result.kind === "plan_not_found") {
      return reply.code(404).send({ error: "plan_not_found" });
    }
    if (result.kind === "free_plan_not_supported") {
      return reply.code(409).send({ error: "free_plan_not_supported" });
    }
    if (result.kind === "existing") {
      return reply.code(200).send({ subscription: result.subscription });
    }
    return reply.code(201).send({ subscription: result.subscription });
  },

  cancelSubscription: async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const parsedParams = subscriptionParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const parsedBody = emptyBodySchema.safeParse(request.body ?? {});
    if (!parsedBody.success) {
      return invalidRequest(reply, parsedBody.error.issues);
    }

    const result = await cancelBillingAccountSubscription(
      userId,
      parsedParams.data.billingAccountId,
      parsedParams.data.subscriptionId,
    );
    if (result.kind === "access_denied") {
      return replyForAccessError(reply, result.access);
    }
    if (result.kind === "subscription_not_found") {
      return reply.code(404).send({ error: "subscription_not_found" });
    }
    if (result.kind === "payment_in_progress") {
      return reply.code(409).send({ error: "payment_in_progress" });
    }
    if (result.kind === "subscription_not_pending") {
      return reply.code(409).send({ error: "subscription_not_pending" });
    }
    return { subscription: result.subscription };
  },
});
