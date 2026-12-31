import type { Prisma } from "../../../generated/prisma/client.js";
import { graceEndFor } from "../../subscriptions/index.js";
import { periodEnd } from "../policies/payment.policy.js";
import { findLiveMandate } from "../repositories/autopay.repository.js";
import {
  activateSubscription,
  createEntitlements,
  findPlanFeatures,
} from "../repositories/payment.repository.js";

type PaidSubscription = {
  status: string;
  planId: string;
  billingInterval: "MONTHLY" | "YEARLY";
  currentPeriodStartsAt: Date | null;
  currentPeriodEndsAt: Date | null;
  graceEndsAt: Date | null;
};

// Gives a subscription one more paid period. The caller holds its row lock.
export const grantPaidPeriod = async (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  subscription: PaidSubscription,
  now: Date,
): Promise<{ isRenewal: boolean }> => {
  const isRenewal = subscription.status !== "PENDING";
  const { currentPeriodEndsAt, graceEndsAt } = subscription;
  // Paying early or within grace continues from the end of the last period.
  const continuesFrom =
    isRenewal &&
    currentPeriodEndsAt &&
    (currentPeriodEndsAt > now || (graceEndsAt && graceEndsAt > now))
      ? currentPeriodEndsAt
      : null;
  const startsAt = continuesFrom ?? now;
  const endsAt = periodEnd(startsAt, subscription.billingInterval);
  const planFeatures = await findPlanFeatures(transaction, subscription.planId);
  if (planFeatures.length > 0) {
    await createEntitlements(
      transaction,
      subscriptionId,
      planFeatures,
      startsAt,
      endsAt,
    );
  }
  const mandate = await findLiveMandate(transaction, subscriptionId);
  await activateSubscription(
    transaction,
    subscriptionId,
    (continuesFrom && subscription.currentPeriodStartsAt) || startsAt,
    endsAt,
    mandate?.status === "ACTIVE" ? graceEndFor(endsAt) : null,
  );
  return { isRenewal };
};
