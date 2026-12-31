import type { FastifyRequest } from "fastify";
import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import {
  RazorpayApiError,
  type RazorpayGateway,
} from "../../../infrastructure/payments/razorpay.js";
import { recordAuditLog } from "../../audit-logs/index.js";
import {
  createMandate,
  findLiveMandate,
  findProviderPlanId,
  findSubscriptionForAutopay,
  setMandateStatus,
  setSubscriptionGrace,
} from "../repositories/autopay.repository.js";
import { lockSubscription } from "../repositories/payment.repository.js";

type Access = { billingAccountId: string; organizationId: string | null };

// Razorpay needs a fixed number of charges; both come to ten years.
const TOTAL_CHARGES = { MONTHLY: 120, YEARLY: 10 } as const;
const transactionOptions = { maxWait: 5_000, timeout: 30_000 };

export const stopAutopay = async (
  transaction: Prisma.TransactionClient,
  subscriptionId: string,
  gateway: RazorpayGateway,
): Promise<boolean> => {
  const mandate = await findLiveMandate(transaction, subscriptionId);
  if (!mandate) {
    return false;
  }
  await gateway.cancelRecurringSubscription(mandate.providerSubscriptionId);
  await setMandateStatus(transaction, mandate.id, "STOPPED");
  return true;
};

const withProviderErrors = async <T>(
  request: FastifyRequest,
  operation: () => Promise<T>,
) => {
  try {
    return await operation();
  } catch (error: unknown) {
    if (error instanceof RazorpayApiError) {
      request.log.error({ err: error }, "Razorpay autopay request failed");
      return { kind: "provider_error" as const };
    }
    throw error;
  }
};

export const enableAutopay = (
  request: FastifyRequest,
  actorUserId: string,
  access: Access,
  subscriptionId: string,
  gateway: RazorpayGateway,
) =>
  withProviderErrors(request, () =>
    prisma.$transaction(async (transaction) => {
      await lockSubscription(
        transaction,
        subscriptionId,
        access.billingAccountId,
      );
      const subscription = await findSubscriptionForAutopay(
        transaction,
        subscriptionId,
        access.billingAccountId,
      );
      if (!subscription) {
        return { kind: "not_found" as const };
      }
      if (subscription.status === "CANCELED") {
        return { kind: "not_renewable" as const };
      }
      if (
        subscription.plan.status !== "ACTIVE" ||
        subscription.plan.product.status !== "ACTIVE"
      ) {
        return { kind: "plan_not_available" as const };
      }

      const now = new Date();
      const existing = await findLiveMandate(transaction, subscription.id);
      if (existing) {
        // An unauthorised mandate expires once its first charge date passes.
        const expired =
          existing.status === "CREATED" &&
          existing.startsAt !== null &&
          existing.startsAt <= now;
        if (!expired) {
          return { kind: "existing" as const, mandate: existing };
        }
        await setMandateStatus(transaction, existing.id, "STOPPED");
      }

      const { amountMinor, currencyCode, billingInterval } = subscription;
      const providerPlanId =
        (await findProviderPlanId(
          transaction,
          amountMinor,
          currencyCode,
          billingInterval,
        )) ??
        (
          await gateway.createPlan({
            name: subscription.plan.name,
            amount: amountMinor,
            currency: currencyCode,
            interval: billingInterval,
          })
        ).id;
      // Do not charge again for time that is already paid for.
      const startsAt =
        subscription.currentPeriodEndsAt &&
        subscription.currentPeriodEndsAt > now
          ? subscription.currentPeriodEndsAt
          : null;
      const providerSubscription = await gateway.createRecurringSubscription({
        planId: providerPlanId,
        totalCount: TOTAL_CHARGES[billingInterval],
        startsAt,
        subscriptionId: subscription.id,
      });
      const mandate = await createMandate(transaction, {
        subscriptionId: subscription.id,
        providerSubscriptionId: providerSubscription.id,
        providerPlanId,
        amountMinor,
        currencyCode,
        billingInterval,
        startsAt,
      });
      await recordAuditLog(transaction, {
        actorUserId,
        organizationId: access.organizationId,
        action: "autopay.enabled",
        targetType: "subscription",
        targetId: subscription.id,
      });
      return { kind: "created" as const, mandate };
    }, transactionOptions),
  );

export const disableAutopay = (
  request: FastifyRequest,
  actorUserId: string,
  access: Access,
  subscriptionId: string,
  gateway: RazorpayGateway,
) =>
  withProviderErrors(request, () =>
    prisma.$transaction(async (transaction) => {
      await lockSubscription(
        transaction,
        subscriptionId,
        access.billingAccountId,
      );
      const subscription = await findSubscriptionForAutopay(
        transaction,
        subscriptionId,
        access.billingAccountId,
      );
      if (!subscription) {
        return { kind: "not_found" as const };
      }
      if (!(await stopAutopay(transaction, subscription.id, gateway))) {
        return { kind: "not_enabled" as const };
      }
      // The paid period still runs to its end; only the grace period goes.
      await setSubscriptionGrace(transaction, subscription.id, null);
      await recordAuditLog(transaction, {
        actorUserId,
        organizationId: access.organizationId,
        action: "autopay.disabled",
        targetType: "subscription",
        targetId: subscription.id,
      });
      return { kind: "disabled" as const };
    }, transactionOptions),
  );
