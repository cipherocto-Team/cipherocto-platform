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

export const findBillingAccount = (billingAccountId: string) =>
  prisma.billingAccount.findUnique({
    where: { id: billingAccountId },
    select: {
      id: true,
      type: true,
      userId: true,
      organizationId: true,
    },
  });

export const findOrganizationMembership = (
  organizationId: string,
  userId: string,
) =>
  prisma.organizationMembership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true },
  });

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
) =>
  prisma.subscription.create({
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
  transaction.paymentTransaction.findUnique({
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
    data: { status: "CANCELED", canceledAt },
  });

export const findSubscriptionByIdOrThrow = (subscriptionId: string) =>
  prisma.subscription.findUniqueOrThrow({
    where: { id: subscriptionId },
    select: subscriptionSelect,
  });
