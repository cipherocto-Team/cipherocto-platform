import { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import type { ListSubscriptionsQuery } from "../schemas/subscription.schema.js";

export const subscriptionSelect = {
  id: true,
  planId: true,
  status: true,
  amountMinor: true,
  currencyCode: true,
  billingInterval: true,
  currentPeriodStartsAt: true,
  currentPeriodEndsAt: true,
  graceEndsAt: true,
  autopayMandates: {
    where: { status: { not: "STOPPED" as const } },
    select: { status: true, providerSubscriptionId: true },
  },
  canceledAt: true,
  createdAt: true,
  updatedAt: true,
  plan: {
    select: {
      key: true,
      name: true,
      product: { select: { key: true, name: true } },
    },
  },
} as const;

export const findSubscriptions = (
  billingAccountId: string,
  query: ListSubscriptionsQuery,
) =>
  prisma.subscription.findMany({
    where: {
      billingAccountId,
      ...(query.cursor ? { id: { gt: query.cursor } } : {}),
    },
    select: subscriptionSelect,
    orderBy: { id: "asc" },
    take: query.pageSize + 1,
  });

export const findSubscriptionByIdempotencyKey = (
  billingAccountId: string,
  idempotencyKey: string,
) =>
  prisma.subscription.findUnique({
    where: {
      billingAccountId_idempotencyKey: { billingAccountId, idempotencyKey },
    },
    select: subscriptionSelect,
  });

export const findPlanForSubscription = (planId: string) =>
  prisma.plan.findUnique({
    where: { id: planId },
    select: {
      id: true,
      amountMinor: true,
      currencyCode: true,
      billingInterval: true,
      status: true,
      product: { select: { status: true } },
    },
  });

export const createSubscription = (
  billingAccountId: string,
  userId: string,
  idempotencyKey: string,
  planId: string,
  amountMinor: number,
  currencyCode: string,
  billingInterval: "MONTHLY" | "YEARLY",
  db: Prisma.TransactionClient = prisma,
) =>
  db.subscription.create({
    data: {
      billingAccountId,
      planId,
      requestedByUserId: userId,
      idempotencyKey,
      amountMinor,
      currencyCode,
      billingInterval,
    },
    select: subscriptionSelect,
  });

export const lockSubscriptionForCancellation = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  billingAccountId: string,
) =>
  transaction.$queryRaw`
    SELECT "id"
    FROM "subscriptions"
    WHERE "id" = ${subscriptionId}::uuid
      AND "billingAccountId" = ${billingAccountId}::uuid
    FOR UPDATE
  `;

export const findSubscriptionForCancellation = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  billingAccountId: string,
) =>
  transaction.subscription.findFirst({
    where: { id: subscriptionId, billingAccountId },
    select: { id: true, status: true },
  });

export const findSubscriptionPayment = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
) =>
  transaction.paymentTransaction.findFirst({
    where: { subscriptionId },
    select: { id: true },
  });

export const markSubscriptionCanceled = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  canceledAt: Date,
) =>
  transaction.subscription.update({
    where: { id: subscriptionId },
    data: { status: "CANCELED", canceledAt, graceEndsAt: null },
  });

export const findSubscriptionByIdOrThrow = (subscriptionId: string) =>
  prisma.subscription.findUniqueOrThrow({
    where: { id: subscriptionId },
    select: subscriptionSelect,
  });

export const findPaidSubscriptionForProduct = (
  billingAccountId: string,
  productId: string,
) =>
  prisma.subscription.findFirst({
    where: {
      billingAccountId,
      plan: { productId },
      currentPeriodStartsAt: { not: null },
    },
    select: { id: true },
  });
