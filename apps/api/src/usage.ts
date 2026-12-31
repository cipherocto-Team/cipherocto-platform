import type { FastifyInstance } from "fastify";
import { Prisma } from "./generated/prisma/client.js";
import { z } from "zod";
import { getBillingAccountAccess, getUserId, replyForAccessError } from "./subscriptions.js";
import { prisma } from "./lib/prisma.js";

const billingAccountParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
});
const usageQuerySchema = z
  .object({
    productKey: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    featureKey: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  })
  .strict();
const recordUsageSchema = usageQuerySchema.extend({
  quantity: z.number().int().min(1).max(2_147_483_647),
});
const idempotencyKeySchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/);

type UsageMeter =
  | {
      error: "feature_not_found" | "feature_not_metered" | "entitlement_not_active";
    }
  | {
      featureId: string;
      featureKey: string;
      limit: number | null;
      periodStartsAt: Date;
      periodEndsAt: Date;
    };

const resolveUsageMeter = async (
  transaction: Prisma.TransactionClient,
  billingAccountId: string,
  productKey: string,
  featureKey: string,
  now: Date,
): Promise<UsageMeter> => {
  const feature = await transaction.feature.findFirst({
    where: {
      key: featureKey,
      product: { key: productKey },
    },
    select: { id: true, key: true, type: true },
  });
  if (!feature) {
    return { error: "feature_not_found" };
  }
  if (feature.type !== "LIMIT") {
    return { error: "feature_not_metered" };
  }

  const grants = await transaction.entitlement.findMany({
    where: {
      featureId: feature.id,
      startsAt: { lte: now },
      expiresAt: { gt: now },
      subscription: {
        billingAccountId,
        status: "ACTIVE",
        currentPeriodStartsAt: { lte: now },
        currentPeriodEndsAt: { gt: now },
      },
    },
    select: { limitValue: true, startsAt: true, expiresAt: true },
  });
  if (grants.length === 0) {
    return { error: "entitlement_not_active" };
  }

  const hasUnlimitedGrant = grants.some(({ limitValue }) => limitValue === null);
  const limit = hasUnlimitedGrant
    ? null
    : grants.reduce(
        (maximum, { limitValue }) => Math.max(maximum, limitValue ?? 0),
        0,
      );
  const winningGrants = hasUnlimitedGrant
    ? grants.filter(({ limitValue }) => limitValue === null)
    : grants.filter(({ limitValue }) => limitValue === limit);
  const periodGrant = winningGrants.reduce((latest, grant) =>
    grant.expiresAt > latest.expiresAt ||
    (grant.expiresAt.getTime() === latest.expiresAt.getTime() &&
      grant.startsAt > latest.startsAt)
      ? grant
      : latest,
  );

  return {
    featureId: feature.id,
    featureKey: feature.key,
    limit,
    periodStartsAt: periodGrant.startsAt,
    periodEndsAt: periodGrant.expiresAt,
  };
};

const getPeriodUsage = async (
  transaction: Prisma.TransactionClient,
  billingAccountId: string,
  featureId: string,
  periodStartsAt: Date,
  periodEndsAt: Date,
): Promise<number> => {
  const aggregate = await transaction.usageRecord.aggregate({
    where: {
      billingAccountId,
      featureId,
      periodStartsAt,
      periodEndsAt,
    },
    _sum: { quantity: true },
  });
  return aggregate._sum.quantity ?? 0;
};

const usageRecordSelect = {
  id: true,
  quantity: true,
  periodStartsAt: true,
  periodEndsAt: true,
  createdAt: true,
  feature: { select: { key: true } },
} as const;

export const registerUsageRoutes = (app: FastifyInstance): void => {
  app.post(
    "/api/v1/billing-accounts/:billingAccountId/usage",
    async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }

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
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedBody.success ? [] : parsedBody.error.issues),
            ...(parsedIdempotencyKey.success
              ? []
              : parsedIdempotencyKey.error.issues),
          ],
        });
      }

      const access = await getBillingAccountAccess(
        userId,
        parsedParams.data.billingAccountId,
        "read",
      );
      if (!("billingAccountId" in access)) {
        return replyForAccessError(reply, access);
      }

      const { productKey, featureKey, quantity } = parsedBody.data;
      const idempotencyKey = parsedIdempotencyKey.data;
      const now = new Date();
      const outcome = await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`
          SELECT "id"
          FROM "billing_accounts"
          WHERE "id" = ${access.billingAccountId}::uuid
          FOR UPDATE
        `;

        const existing = await transaction.usageRecord.findUnique({
          where: {
            billingAccountId_idempotencyKey: {
              billingAccountId: access.billingAccountId,
              idempotencyKey,
            },
          },
          select: {
            id: true,
            quantity: true,
            periodStartsAt: true,
            periodEndsAt: true,
            createdAt: true,
            feature: {
              select: {
                key: true,
                product: { select: { key: true } },
              },
            },
          },
        });
        if (existing) {
          if (
            existing.feature.key !== featureKey ||
            existing.feature.product.key !== productKey ||
            existing.quantity !== quantity
          ) {
            return { error: "idempotency_key_reused" as const };
          }
          return {
            existing: {
              id: existing.id,
              quantity: existing.quantity,
              periodStartsAt: existing.periodStartsAt,
              periodEndsAt: existing.periodEndsAt,
              createdAt: existing.createdAt,
              feature: { key: existing.feature.key },
            },
          };
        }

        const meter = await resolveUsageMeter(
          transaction,
          access.billingAccountId,
          productKey,
          featureKey,
          now,
        );
        if ("error" in meter) {
          return meter;
        }

        const used = await getPeriodUsage(
          transaction,
          access.billingAccountId,
          meter.featureId,
          meter.periodStartsAt,
          meter.periodEndsAt,
        );
        if (meter.limit !== null && used + quantity > meter.limit) {
          return {
            error: "usage_limit_exceeded" as const,
            used,
            limit: meter.limit,
          };
        }

        const usage = await transaction.usageRecord.create({
          data: {
            billingAccountId: access.billingAccountId,
            featureId: meter.featureId,
            quantity,
            periodStartsAt: meter.periodStartsAt,
            periodEndsAt: meter.periodEndsAt,
            idempotencyKey,
          },
          select: usageRecordSelect,
        });
        return { usage };
      });

      if ("error" in outcome) {
        const statusCode =
          outcome.error === "feature_not_found"
            ? 404
            : outcome.error === "entitlement_not_active"
              ? 403
              : 409;
        return reply.code(statusCode).send(outcome);
      }
      if ("existing" in outcome) {
        return reply.code(200).send({ usage: outcome.existing });
      }
      return reply.code(201).send({ usage: outcome.usage });
    },
  );

  app.get(
    "/api/v1/billing-accounts/:billingAccountId/usage",
    async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = billingAccountParamsSchema.safeParse(request.params);
      const parsedQuery = usageQuerySchema.safeParse(request.query);
      if (!parsedParams.success || !parsedQuery.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedQuery.success ? [] : parsedQuery.error.issues),
          ],
        });
      }

      const access = await getBillingAccountAccess(
        userId,
        parsedParams.data.billingAccountId,
        "read",
      );
      if (!("billingAccountId" in access)) {
        return replyForAccessError(reply, access);
      }

      const now = new Date();
      const outcome = await prisma.$transaction(async (transaction) => {
        const meter = await resolveUsageMeter(
          transaction,
          access.billingAccountId,
          parsedQuery.data.productKey,
          parsedQuery.data.featureKey,
          now,
        );
        if ("error" in meter) {
          return meter;
        }
        const used = await getPeriodUsage(
          transaction,
          access.billingAccountId,
          meter.featureId,
          meter.periodStartsAt,
          meter.periodEndsAt,
        );
        return { meter, used };
      });

      if ("error" in outcome) {
        const statusCode =
          outcome.error === "feature_not_found"
            ? 404
            : outcome.error === "entitlement_not_active"
              ? 403
              : 409;
        return reply.code(statusCode).send({ error: outcome.error });
      }

      return {
        productKey: parsedQuery.data.productKey,
        featureKey: outcome.meter.featureKey,
        used: outcome.used,
        limit: outcome.meter.limit,
        remaining:
          outcome.meter.limit === null
            ? null
            : Math.max(0, outcome.meter.limit - outcome.used),
        periodStartsAt: outcome.meter.periodStartsAt,
        periodEndsAt: outcome.meter.periodEndsAt,
      };
    },
  );
};
