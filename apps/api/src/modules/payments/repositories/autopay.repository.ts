import type { Prisma } from "../../../generated/prisma/client.js";
import type { BillingInterval } from "../../../infrastructure/payments/razorpay.js";

export const findSubscriptionForAutopay = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  billingAccountId: string,
) =>
  transaction.subscription.findFirst({
    where: { id: subscriptionId, billingAccountId },
    select: {
      id: true,
      status: true,
      amountMinor: true,
      currencyCode: true,
      billingInterval: true,
      currentPeriodEndsAt: true,
      plan: {
        select: {
          name: true,
          status: true,
          product: { select: { status: true } },
        },
      },
    },
  });

export const findLiveMandate = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
) =>
  transaction.autopayMandate.findFirst({
    where: { subscriptionId, status: { not: "STOPPED" } },
  });

export const findMandateByProviderId = (
  transaction: Prisma.TransactionClient,
  providerSubscriptionId: string,
) =>
  transaction.autopayMandate.findUnique({
    where: { providerSubscriptionId },
    select: { id: true, subscriptionId: true, status: true },
  });

export const findProviderPlanId = async (
  transaction: Prisma.TransactionClient,
  amountMinor: number,
  currencyCode: string,
  billingInterval: BillingInterval,
): Promise<string | null> => {
  const mandate = await transaction.autopayMandate.findFirst({
    where: { amountMinor, currencyCode, billingInterval },
    select: { providerPlanId: true },
  });
  return mandate?.providerPlanId ?? null;
};

export const createMandate = (
  transaction: Prisma.TransactionClient,
  data: Prisma.AutopayMandateUncheckedCreateInput,
) => transaction.autopayMandate.create({ data });

export const setMandateStatus = (
  transaction: Prisma.TransactionClient,
  mandateId: string,
  status: "ACTIVE" | "STOPPED",
) =>
  transaction.autopayMandate.update({
    where: { id: mandateId },
    data: { status },
  });

export const setSubscriptionGrace = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  graceEndsAt: Date | null,
) =>
  transaction.subscription.update({
    where: { id: subscriptionId },
    data: { graceEndsAt },
  });

export const markSubscriptionPastDue = (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
) =>
  transaction.subscription.update({
    where: { id: subscriptionId },
    data: { status: "PAST_DUE" },
  });
