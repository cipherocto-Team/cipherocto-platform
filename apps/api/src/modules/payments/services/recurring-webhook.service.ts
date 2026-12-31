import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import { isUniqueConstraintError } from "../../../common/errors/unique-constraint.js";
import { recordAuditLog } from "../../audit-logs/index.js";
import { graceEndFor } from "../../subscriptions/index.js";
import {
  findMandateByProviderId,
  markSubscriptionPastDue,
  setMandateStatus,
  setSubscriptionGrace,
} from "../repositories/autopay.repository.js";
import {
  createCapturedPayment,
  createWebhookEvent,
  findPaymentByProviderPayment,
  findSubscriptionForWebhook,
  findWebhookEvent,
  lockSubscriptionById,
} from "../repositories/payment.repository.js";
import type { RecurringEvent } from "../types/payment.types.js";
import { grantPaidPeriod } from "./period.service.js";

// A failed charge can only concern a period that is ending about now.
const FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000;

const applyRecurringEvent = async (
  transaction: Prisma.TransactionClient,
  event: RecurringEvent,
) => {
  const mandate = await findMandateByProviderId(
    transaction,
    event.providerSubscriptionId,
  );
  if (!mandate) {
    return "unmatched" as const;
  }
  const { subscriptionId } = mandate;
  await lockSubscriptionById(transaction, subscriptionId);
  // Read again under the lock: it may have been stopped in the meantime.
  const current = await findMandateByProviderId(
    transaction,
    event.providerSubscriptionId,
  );
  const subscription = await findSubscriptionForWebhook(
    transaction,
    subscriptionId,
  );
  if (!current || !subscription) {
    return "unmatched" as const;
  }
  const auditEntry = {
    actorUserId: null,
    organizationId: subscription.billingAccount.organizationId,
    targetType: "subscription",
    targetId: subscriptionId,
  };
  const now = new Date();

  if (event.type === "charged") {
    const { payment } = event;
    if (await findPaymentByProviderPayment(transaction, payment.id)) {
      return "already_captured" as const;
    }
    if (
      payment.amount !== subscription.amountMinor ||
      payment.currency !== subscription.currencyCode
    ) {
      return "mismatch" as const;
    }
    await createCapturedPayment(transaction, subscriptionId, payment, now);
    const metadata = {
      amountMinor: payment.amount,
      currencyCode: payment.currency,
    };
    if (subscription.status === "CANCELED") {
      await recordAuditLog(transaction, {
        ...auditEntry,
        action: "payment.captured_after_cancel",
        metadata,
      });
      return "not_activatable" as const;
    }
    // A charge proves the mandate is authorised, whatever order events arrive in.
    if (current.status === "CREATED") {
      await setMandateStatus(transaction, current.id, "ACTIVE");
    }
    const { isRenewal } = await grantPaidPeriod(
      transaction,
      subscriptionId,
      subscription,
      now,
    );
    await recordAuditLog(transaction, {
      ...auditEntry,
      action: isRenewal ? "subscription.renewed" : "subscription.activated",
      metadata,
    });
    return "captured" as const;
  }

  if (current.status === "STOPPED") {
    return "ignored" as const;
  }
  const { currentPeriodEndsAt } = subscription;
  if (event.type === "authorised") {
    await setMandateStatus(transaction, current.id, "ACTIVE");
    if (subscription.status === "ACTIVE" && currentPeriodEndsAt) {
      await setSubscriptionGrace(
        transaction,
        subscriptionId,
        graceEndFor(currentPeriodEndsAt),
      );
    }
  } else if (event.type === "failed") {
    if (
      subscription.status === "ACTIVE" &&
      currentPeriodEndsAt &&
      currentPeriodEndsAt.getTime() <= now.getTime() + FAILURE_WINDOW_MS
    ) {
      await markSubscriptionPastDue(transaction, subscriptionId);
      await recordAuditLog(transaction, {
        ...auditEntry,
        action: "subscription.past_due",
      });
    }
  } else {
    await setMandateStatus(transaction, current.id, "STOPPED");
    await setSubscriptionGrace(transaction, subscriptionId, null);
    await recordAuditLog(transaction, {
      ...auditEntry,
      action: "autopay.disabled",
    });
  }
  return "applied" as const;
};

export const processRecurringWebhook = async (
  providerEventId: string,
  eventType: string,
  event: RecurringEvent,
) => {
  try {
    return await prisma.$transaction(async (transaction) => {
      if (await findWebhookEvent(transaction, providerEventId)) {
        return "duplicate" as const;
      }
      await createWebhookEvent(transaction, providerEventId, eventType);
      return applyRecurringEvent(transaction, event);
    });
  } catch (error: unknown) {
    // A concurrent delivery of the same event won; Razorpay needs no retry.
    if (isUniqueConstraintError(error)) {
      return "duplicate" as const;
    }
    throw error;
  }
};
