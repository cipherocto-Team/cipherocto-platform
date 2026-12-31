import { Prisma } from "../../../generated/prisma/client.js";

export const usageRecordSelect = {
  id: true,
  quantity: true,
  periodStartsAt: true,
  periodEndsAt: true,
  createdAt: true,
  feature: { select: { key: true } },
} as const;

export const lockBillingAccount = (
  transaction: Prisma.TransactionClient,
  billingAccountId: string,
) =>
  transaction.$queryRaw`
    SELECT "id"
    FROM "billing_accounts"
    WHERE "id" = ${billingAccountId}::uuid
    FOR UPDATE
  `;

export const findExistingUsage = (
  transaction: Prisma.TransactionClient,
  billingAccountId: string,
  idempotencyKey: string,
) =>
  transaction.usageRecord.findUnique({
    where: {
      billingAccountId_idempotencyKey: {
        billingAccountId,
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

export const findMeterFeature = (
  transaction: Prisma.TransactionClient,
  productKey: string,
  featureKey: string,
) =>
  transaction.feature.findFirst({
    where: {
      key: featureKey,
      product: { key: productKey },
    },
    select: { id: true, key: true, type: true },
  });

export const findMeterGrants = (
  transaction: Prisma.TransactionClient,
  billingAccountId: string,
  featureId: string,
  now: Date,
) =>
  transaction.entitlement.findMany({
    where: {
      featureId,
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

export const getPeriodUsage = (
  transaction: Prisma.TransactionClient,
  billingAccountId: string,
  featureId: string,
  periodStartsAt: Date,
  periodEndsAt: Date,
) =>
  transaction.usageRecord.aggregate({
    where: { billingAccountId, featureId, periodStartsAt, periodEndsAt },
    _sum: { quantity: true },
  });

export const createUsageRecord = (
  transaction: Prisma.TransactionClient,
  billingAccountId: string,
  featureId: string,
  quantity: number,
  periodStartsAt: Date,
  periodEndsAt: Date,
  idempotencyKey: string,
) =>
  transaction.usageRecord.create({
    data: {
      billingAccountId,
      featureId,
      quantity,
      periodStartsAt,
      periodEndsAt,
      idempotencyKey,
    },
    select: usageRecordSelect,
  });
