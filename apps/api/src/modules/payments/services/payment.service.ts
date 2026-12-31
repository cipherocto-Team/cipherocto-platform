import { randomUUID } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { paginate } from "../../../common/pagination/paginate.js";
import type { PaymentListQuery } from "../schemas/payment.schema.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import {
  RazorpayApiError,
  type RazorpayGateway,
} from "../../../infrastructure/payments/razorpay.js";
import {
  findPaymentByProviderOrder,
  findBillingAccountPayments,
  findOpenPayment,
  findPlanFeatures,
  findSubscriptionForCheckout,
  findSubscriptionForWebhook,
  findWebhookEvent,
  findWebhookEventById,
  lockSubscription,
  lockSubscriptionById,
  createPaymentTransaction,
  createWebhookEvent,
  createEntitlements,
  markPaymentCaptured,
  activateSubscription,
} from "../repositories/payment.repository.js";
import { periodEnd } from "../policies/payment.policy.js";
import type { CapturedPayment } from "../types/payment.types.js";
import { isUniqueConstraintError } from "../../../common/errors/unique-constraint.js";
import { recordAuditLog } from "../../audit-logs/index.js";

type OrderPurpose = "initial" | "renewal";

export const createPaymentOrder = async (
  purpose: OrderPurpose,
  request: FastifyRequest,
  actorUserId: string,
  access: { billingAccountId: string; organizationId: string | null },
  subscriptionId: string,
  gateway: RazorpayGateway,
) => {
  if (!gateway.keyId) {
    return { kind: "provider_unavailable" as const };
  }

  try {
    return await prisma.$transaction(
      async (transaction) => {
        await lockSubscription(
          transaction,
          subscriptionId,
          access.billingAccountId,
        );
        const subscription = await findSubscriptionForCheckout(
          transaction,
          subscriptionId,
          access.billingAccountId,
        );
        if (!subscription) {
          return { kind: "not_found" as const };
        }
        if (purpose === "initial") {
          if (subscription.status !== "PENDING") {
            return { kind: "not_pending" as const };
          }
        } else {
          if (
            subscription.status === "PENDING" ||
            subscription.status === "CANCELED"
          ) {
            return { kind: "not_renewable" as const };
          }
          if (
            subscription.plan.status !== "ACTIVE" ||
            subscription.plan.product.status !== "ACTIVE"
          ) {
            return { kind: "plan_not_available" as const };
          }
          // At most one period can be paid in advance.
          if (
            subscription.currentPeriodEndsAt &&
            subscription.currentPeriodEndsAt >
              periodEnd(new Date(), subscription.billingInterval)
          ) {
            return { kind: "already_renewed" as const };
          }
        }
        if (subscription.amountMinor <= 0) {
          return { kind: "unsupported_free_plan" as const };
        }

        const existing = await findOpenPayment(
          transaction,
          subscription.id,
        );
        if (existing) {
          return { kind: "existing" as const, payment: existing };
        }

        // Receipts are unique and at most 40 characters.
        const receipt =
          purpose === "initial"
            ? `sub_${subscription.id.replaceAll("-", "")}`
            : `ren_${randomUUID().replaceAll("-", "")}`;
        const order = await gateway.createOrder({
          amount: subscription.amountMinor,
          currency: subscription.currencyCode,
          receipt,
          subscriptionId: subscription.id,
        });
        const payment = await createPaymentTransaction(
          transaction,
          subscription.id,
          receipt,
          order.id,
          order.amount,
          order.currency,
        );
        await recordAuditLog(transaction, {
          actorUserId,
          organizationId: access.organizationId,
          action: "payment.order_created",
          targetType: "subscription",
          targetId: subscription.id,
          metadata: {
            amountMinor: order.amount,
            currencyCode: order.currency,
          },
        });
        return { kind: "created" as const, payment };
      },
      { maxWait: 5_000, timeout: 15_000 },
    );
  } catch (error: unknown) {
    if (error instanceof RazorpayApiError) {
      request.log.error({ err: error }, "Razorpay order creation failed");
      return { kind: "provider_error" as const };
    }
    throw error;
  }
};

export const processCapturedWebhook = async (
  providerEventId: string,
  eventType: string,
  capturedPayment: CapturedPayment | null,
) => {
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const previousEvent = await findWebhookEvent(
        transaction,
        providerEventId,
      );
      if (previousEvent) {
        return "duplicate" as const;
      }

      const paymentTransaction = capturedPayment
        ? await findPaymentByProviderOrder(
            transaction,
            capturedPayment.order_id,
          )
        : null;

      await createWebhookEvent(
        transaction,
        providerEventId,
        eventType,
        paymentTransaction?.id,
      );

      if (!capturedPayment || !paymentTransaction) {
        return "unmatched" as const;
      }
      if (
        paymentTransaction.amountMinor !== capturedPayment.amount ||
        paymentTransaction.currencyCode !== capturedPayment.currency
      ) {
        return "mismatch" as const;
      }

      await lockSubscriptionById(
        transaction,
        paymentTransaction.subscriptionId,
      );
      const subscription = await findSubscriptionForWebhook(
        transaction,
        paymentTransaction.subscriptionId,
      );
      if (!subscription) {
        return "not_activatable" as const;
      }

      const now = new Date();
      const claimed = await markPaymentCaptured(
        transaction,
        paymentTransaction.id,
        capturedPayment.id,
        now,
      );
      if (claimed.count !== 1) {
        return "not_activatable" as const;
      }

      const auditEntry = {
        actorUserId: null,
        organizationId: subscription.billingAccount.organizationId,
        targetType: "subscription",
        targetId: paymentTransaction.subscriptionId,
        metadata: {
          amountMinor: paymentTransaction.amountMinor,
          currencyCode: paymentTransaction.currencyCode,
        },
      };
      // The money arrived, so it is recorded for a refund, without access.
      if (subscription.status === "CANCELED") {
        await recordAuditLog(transaction, {
          ...auditEntry,
          action: "payment.captured_after_cancel",
        });
        return "not_activatable" as const;
      }

      const isRenewal = subscription.status !== "PENDING";
      // Renewing early adds a period after the one already paid for.
      const paidThrough =
        isRenewal &&
        subscription.currentPeriodEndsAt &&
        subscription.currentPeriodEndsAt > now
          ? subscription.currentPeriodEndsAt
          : null;
      const startsAt = paidThrough ?? now;
      const endsAt = periodEnd(startsAt, subscription.billingInterval);
      const planFeatures = await findPlanFeatures(
        transaction,
        subscription.planId,
      );
      if (planFeatures.length > 0) {
        await createEntitlements(
          transaction,
          paymentTransaction.subscriptionId,
          planFeatures,
          startsAt,
          endsAt,
        );
      }
      await activateSubscription(
        transaction,
        paymentTransaction.subscriptionId,
        (paidThrough && subscription.currentPeriodStartsAt) || startsAt,
        endsAt,
      );
      await recordAuditLog(transaction, {
        ...auditEntry,
        action: isRenewal ? "subscription.renewed" : "subscription.activated",
      });
      return "captured" as const;
    });
    return { kind: "processed" as const, result };
  } catch (error: unknown) {
    if (!isUniqueConstraintError(error)) {
      throw error;
    }
    const existingEvent = await findWebhookEventById(providerEventId);
    if (existingEvent) {
      return { kind: "processed" as const, result: "duplicate" as const };
    }
    throw error;
  }
};

export const listBillingAccountPayments = async (
  billingAccountId: string,
  query: PaymentListQuery,
) => {
  const payments = await findBillingAccountPayments(
    billingAccountId,
    query.cursor,
    query.pageSize + 1,
  );
  const { items, pagination } = paginate(
    payments,
    query.pageSize,
    (payment) => payment.id,
  );
  return { payments: items, pagination };
};
