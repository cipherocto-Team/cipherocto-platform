import type { RazorpayGateway } from "../../../infrastructure/payments/razorpay.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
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
import { invalidRequest } from "../../../common/http/invalid-request.js";
import { replyForAccessError } from "../../billing-accounts/index.js";

export const createSubscriptionControllers = (gateway: RazorpayGateway) => ({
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
      gateway,
    );
    if (result.kind === "access_denied") {
      return replyForAccessError(reply, result.access);
    }
    if (result.kind === "provider_error") {
      request.log.error({ err: result.error }, "Stopping autopay failed");
      return reply.code(502).send({ error: "payment_provider_error" });
    }
    if (result.kind === "subscription_not_found") {
      return reply.code(404).send({ error: "subscription_not_found" });
    }
    if (result.kind === "payment_in_progress") {
      return reply.code(409).send({ error: "payment_in_progress" });
    }
    return { subscription: result.subscription };
  },
});
