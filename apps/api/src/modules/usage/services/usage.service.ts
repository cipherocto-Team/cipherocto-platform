import type { FastifyRequest } from "fastify";
import { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import { authorizeBillingAccountRequest } from "../../service-auth/index.js";
import {
  createUsageRecord,
  findExistingUsage,
  findMeterFeature,
  findMeterGrants,
  getPeriodUsage,
  lockBillingAccount,
} from "../repositories/usage.repository.js";
import { isSameUsageRequest, resolveUsageMeter } from "../policies/usage.policy.js";
import type { RecordUsageInput, UsageQuery } from "../schemas/usage.schema.js";

const resolveMeter = async (
  transaction: Prisma.TransactionClient,
  billingAccountId: string,
  productKey: string,
  featureKey: string,
  now: Date,
) => {
  const feature = await findMeterFeature(transaction, productKey, featureKey);
  if (!feature || feature.type !== "LIMIT") {
    return resolveUsageMeter(feature, []);
  }
  const grants = await findMeterGrants(
    transaction,
    billingAccountId,
    feature.id,
    now,
  );
  return resolveUsageMeter(feature, grants);
};

export const recordBillingAccountUsage = async (
  request: FastifyRequest,
  billingAccountId: string,
  input: RecordUsageInput,
  idempotencyKey: string,
) => {
  const access = await authorizeBillingAccountRequest(
    request,
    billingAccountId,
    input.productKey,
    "usage:write",
  );
  if (!("billingAccountId" in access)) {
    return {
      kind: "access_denied" as const,
      statusCode: access.statusCode,
      error: access.error,
    };
  }

  const { productKey, featureKey, quantity } = input;
  const now = new Date();
  return prisma.$transaction(async (transaction) => {
    await lockBillingAccount(transaction, access.billingAccountId);

    const existing = await findExistingUsage(
      transaction,
      access.billingAccountId,
      idempotencyKey,
    );
    if (existing) {
      if (!isSameUsageRequest(existing, productKey, featureKey, quantity)) {
        return { kind: "error" as const, error: "idempotency_key_reused" as const };
      }
      return {
        kind: "existing" as const,
        usage: {
          id: existing.id,
          quantity: existing.quantity,
          periodStartsAt: existing.periodStartsAt,
          periodEndsAt: existing.periodEndsAt,
          createdAt: existing.createdAt,
          feature: { key: existing.feature.key },
        },
      };
    }

    const meter = await resolveMeter(
      transaction,
      access.billingAccountId,
      productKey,
      featureKey,
      now,
    );
    if ("error" in meter) {
      return { kind: "error" as const, error: meter.error };
    }

    const aggregate = await getPeriodUsage(
      transaction,
      access.billingAccountId,
      meter.featureId,
      meter.periodStartsAt,
      meter.periodEndsAt,
    );
    const used = aggregate._sum.quantity ?? 0;
    if (meter.limit !== null && used + quantity > meter.limit) {
      return {
        kind: "error" as const,
        error: "usage_limit_exceeded" as const,
        used,
        limit: meter.limit,
      };
    }

    return {
      kind: "created" as const,
      usage: await createUsageRecord(
        transaction,
        access.billingAccountId,
        meter.featureId,
        quantity,
        meter.periodStartsAt,
        meter.periodEndsAt,
        idempotencyKey,
      ),
    };
  });
};

export const getBillingAccountUsage = async (
  request: FastifyRequest,
  billingAccountId: string,
  query: UsageQuery,
) => {
  const access = await authorizeBillingAccountRequest(
    request,
    billingAccountId,
    query.productKey,
    "usage:read",
  );
  if (!("billingAccountId" in access)) {
    return {
      kind: "access_denied" as const,
      statusCode: access.statusCode,
      error: access.error,
    };
  }

  const now = new Date();
  const outcome = await prisma.$transaction(async (transaction) => {
    const meter = await resolveMeter(
      transaction,
      access.billingAccountId,
      query.productKey,
      query.featureKey,
      now,
    );
    if ("error" in meter) {
      return { kind: "error" as const, error: meter.error };
    }
    const aggregate = await getPeriodUsage(
      transaction,
      access.billingAccountId,
      meter.featureId,
      meter.periodStartsAt,
      meter.periodEndsAt,
    );
    return {
      kind: "summary" as const,
      meter,
      used: aggregate._sum.quantity ?? 0,
    };
  });

  if (outcome.kind === "error") {
    return outcome;
  }
  return {
    kind: "summary" as const,
    productKey: query.productKey,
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
};
