import type { FastifyRequest } from "fastify";
import { prisma } from "../../../infrastructure/database/prisma.js";
import {
  RazorpayApiError,
  type RazorpayGateway,
} from "../../../infrastructure/payments/razorpay.js";
import {
  findPaymentByProviderOrder,
  findPaymentBySubscription,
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

export const createCheckout = async (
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
        if (subscription.status !== "PENDING") {
          return { kind: "not_pending" as const };
        }
        if (subscription.amountMinor <= 0) {
          return { kind: "unsupported_free_plan" as const };
        }

        const existing = await findPaymentBySubscription(
          transaction,
          subscription.id,
        );
        if (existing) {
          return { kind: "existing" as const, payment: existing };
        }

        const receipt = `sub_${subscription.id.replaceAll("-", "")}`;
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
      if (
        !subscription ||
        subscription.status !== "PENDING" ||
        paymentTransaction.status !== "CREATED"
      ) {
        return "not_activatable" as const;
      }

      const startsAt = new Date();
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
      await markPaymentCaptured(
        transaction,
        paymentTransaction.id,
        capturedPayment.id,
        startsAt,
      );
      await activateSubscription(
        transaction,
        paymentTransaction.subscriptionId,
        startsAt,
        endsAt,
      );
      await recordAuditLog(transaction, {
        actorUserId: null,
        organizationId: subscription.billingAccount.organizationId,
        action: "subscription.activated",
        targetType: "subscription",
        targetId: paymentTransaction.subscriptionId,
        metadata: {
          amountMinor: paymentTransaction.amountMinor,
          currencyCode: paymentTransaction.currencyCode,
        },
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
