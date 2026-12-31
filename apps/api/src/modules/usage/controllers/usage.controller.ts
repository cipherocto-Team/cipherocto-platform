import type { FastifyReply, FastifyRequest } from "fastify";
import {
  billingAccountParamsSchema,
  idempotencyKeySchema,
  recordUsageSchema,
  usageQuerySchema,
} from "../schemas/usage.schema.js";
import {
  getBillingAccountUsage,
  recordBillingAccountUsage,
} from "../services/usage.service.js";

const invalidRequest = (reply: FastifyReply, issues: unknown[]) =>
  reply.code(400).send({ error: "invalid_request", issues });

const getUsageErrorStatus = (error: string): number =>
  error === "feature_not_found"
    ? 404
    : error === "entitlement_not_active"
      ? 403
      : 409;

export const createUsageControllers = () => ({
  recordUsage: async (request: FastifyRequest, reply: FastifyReply) => {
    const parsedParams = billingAccountParamsSchema.safeParse(request.params);
    const parsedBody = recordUsageSchema.safeParse(request.body);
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

    const result = await recordBillingAccountUsage(
      request,
      parsedParams.data.billingAccountId,
      parsedBody.data,
      parsedIdempotencyKey.data,
    );
    if (result.kind === "access_denied") {
      return reply.code(result.statusCode).send({ error: result.error });
    }
    if (result.kind === "error") {
      return reply.code(getUsageErrorStatus(result.error)).send({
        error: result.error,
        ...("used" in result ? { used: result.used, limit: result.limit } : {}),
      });
    }
    if (result.kind === "existing") {
      return reply.code(200).send({ usage: result.usage });
    }
    return reply.code(201).send({ usage: result.usage });
  },

  getUsage: async (request: FastifyRequest, reply: FastifyReply) => {
    const parsedParams = billingAccountParamsSchema.safeParse(request.params);
    const parsedQuery = usageQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ]);
    }
    const result = await getBillingAccountUsage(
      request,
      parsedParams.data.billingAccountId,
      parsedQuery.data,
    );
    if (result.kind === "access_denied") {
      return reply.code(result.statusCode).send({ error: result.error });
    }
    if (result.kind === "error") {
      return reply
        .code(getUsageErrorStatus(result.error))
        .send({ error: result.error });
    }
    return {
      productKey: result.productKey,
      featureKey: result.featureKey,
      used: result.used,
      limit: result.limit,
      remaining: result.remaining,
      periodStartsAt: result.periodStartsAt,
      periodEndsAt: result.periodEndsAt,
    };
  },
});
