import { prisma } from "../../../infrastructure/database/prisma.js";
import type { Prisma } from "../../../generated/prisma/client.js";

export const lockSubscription = (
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

export const lockSubscriptionById = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
) =>
  transaction.$queryRaw`
    SELECT "id"
    FROM "subscriptions"
    WHERE "id" = ${subscriptionId}::uuid
    FOR UPDATE
  `;

export const findSubscriptionForCheckout = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  billingAccountId: string,
) =>
  transaction.subscription.findFirst({
    where: { id: subscriptionId, billingAccountId },
    select: {
      id: true,
      amountMinor: true,
      currencyCode: true,
      status: true,
    },
  });

export const findPaymentBySubscription = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
) => transaction.paymentTransaction.findUnique({ where: { subscriptionId } });

export const createPaymentTransaction = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  receipt: string,
  providerOrderId: string,
  amountMinor: number,
  currencyCode: string,
) =>
  transaction.paymentTransaction.create({
    data: {
      subscriptionId,
      provider: "RAZORPAY",
      receipt,
      providerOrderId,
      amountMinor,
      currencyCode,
    },
  });

export const findWebhookEvent = (
  transaction: Prisma.TransactionClient,
  providerEventId: string,
) =>
  transaction.paymentWebhookEvent.findUnique({
    where: {
      provider_providerEventId: {
        provider: "RAZORPAY",
        providerEventId,
      },
    },
    select: { id: true },
  });

export const findPaymentByProviderOrder = (
  transaction: Prisma.TransactionClient,
  providerOrderId: string,
) =>
  transaction.paymentTransaction.findUnique({
    where: { providerOrderId },
    select: {
      id: true,
      subscriptionId: true,
      amountMinor: true,
      currencyCode: true,
      status: true,
    },
  });

export const createWebhookEvent = (
  transaction: Prisma.TransactionClient,
  providerEventId: string,
  eventType: string,
  paymentTransactionId?: string,
) =>
  transaction.paymentWebhookEvent.create({
    data: {
      provider: "RAZORPAY",
      providerEventId,
      eventType,
      ...(paymentTransactionId ? { paymentTransactionId } : {}),
    },
  });

export const findSubscriptionForWebhook = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
) =>
  transaction.subscription.findUnique({
    where: { id: subscriptionId },
    select: {
      status: true,
      billingInterval: true,
      planId: true,
      billingAccount: { select: { organizationId: true } },
    },
  });

export const findPlanFeatures = (
  transaction: Prisma.TransactionClient,
  planId: string,
) =>
  transaction.planFeature.findMany({
    where: { planId },
    select: { featureId: true, limitValue: true },
  });

export const findWebhookEventById = (providerEventId: string) =>
  prisma.paymentWebhookEvent.findUnique({
    where: {
      provider_providerEventId: {
        provider: "RAZORPAY",
        providerEventId,
      },
    },
    select: { id: true },
  });

export const createEntitlements = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  planFeatures: Array<{ featureId: string; limitValue: number | null }>,
  startsAt: Date,
  expiresAt: Date,
) =>
  transaction.entitlement.createMany({
    data: planFeatures.map(({ featureId, limitValue }) => ({
      subscriptionId,
      featureId,
      limitValue,
      startsAt,
      expiresAt,
    })),
  });

export const markPaymentCaptured = (
  transaction: Prisma.TransactionClient,
  paymentTransactionId: string,
  providerPaymentId: string,
  capturedAt: Date,
) =>
  transaction.paymentTransaction.update({
    where: { id: paymentTransactionId },
    data: { providerPaymentId, status: "CAPTURED", capturedAt },
  });

export const activateSubscription = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  currentPeriodStartsAt: Date,
  currentPeriodEndsAt: Date,
) =>
  transaction.subscription.update({
    where: { id: subscriptionId },
    data: { status: "ACTIVE", currentPeriodStartsAt, currentPeriodEndsAt },
  });
