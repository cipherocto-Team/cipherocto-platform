import {
  RazorpayApiError,
  type RazorpayGateway,
} from "../../../infrastructure/payments/razorpay.js";
import { stopAutopay } from "../../payments/index.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import {
  createSubscription as persistSubscription,
  findPlanForSubscription,
  findSubscriptionByIdempotencyKey,
  findSubscriptionByIdOrThrow,
  findSubscriptionForCancellation,
  findSubscriptionPayment,
  findSubscriptions,
  lockSubscriptionForCancellation,
  markSubscriptionCanceled,
} from "../repositories/subscription.repository.js";
import type {
  CreateSubscriptionInput,
  ListSubscriptionsQuery,
} from "../schemas/subscription.schema.js";
import { isUniqueConstraintError } from "../../../common/errors/unique-constraint.js";
import { paginate } from "../../../common/pagination/paginate.js";
import { getBillingAccountAccess } from "../../billing-accounts/index.js";
import { recordAuditLog, withAuditLog } from "../../audit-logs/index.js";

export const listBillingAccountSubscriptions = async (
  userId: string,
  billingAccountId: string,
  query: ListSubscriptionsQuery,
) => {
  const access = await getBillingAccountAccess(userId, billingAccountId, "read");
  if (!("billingAccountId" in access)) {
    return { kind: "access_denied" as const, access };
  }
  const subscriptions = await findSubscriptions(access.billingAccountId, query);
  const { items, pagination } = paginate(
    subscriptions,
    query.pageSize,
    (item) => item.id,
  );
  return {
    kind: "listed" as const,
    subscriptions: items,
    pagination,
  };
};

export const createBillingAccountSubscription = async (
  userId: string,
  billingAccountId: string,
  input: CreateSubscriptionInput,
  idempotencyKey: string,
) => {
  const access = await getBillingAccountAccess(
    userId,
    billingAccountId,
    "manage",
  );
  if (!("billingAccountId" in access)) {
    return { kind: "access_denied" as const, access };
  }

  const existing = await findSubscriptionByIdempotencyKey(
    access.billingAccountId,
    idempotencyKey,
  );
  if (existing) {
    if (existing.planId !== input.planId) {
      return { kind: "idempotency_key_reused" as const };
    }
    return { kind: "existing" as const, subscription: existing };
  }

  const plan = await findPlanForSubscription(input.planId);
  if (
    !plan ||
    plan.status !== "ACTIVE" ||
    plan.product.status !== "ACTIVE"
  ) {
    return { kind: "plan_not_found" as const };
  }
  if (plan.amountMinor === 0) {
    return { kind: "free_plan_not_supported" as const };
  }

  try {
    return {
      kind: "created" as const,
      subscription: await withAuditLog(
        (db) =>
          persistSubscription(
            access.billingAccountId,
            userId,
            idempotencyKey,
            plan.id,
            plan.amountMinor,
            plan.currencyCode,
            plan.billingInterval,
            db,
          ),
        (result) => ({
          actorUserId: userId,
          organizationId: access.organizationId,
          action: "subscription.requested",
          targetType: "subscription",
          targetId: result.id,
          metadata: { planId: plan.id },
        }),
      ),
    };
  } catch (error: unknown) {
    if (!isUniqueConstraintError(error)) {
      throw error;
    }

    const racedRequest = await findSubscriptionByIdempotencyKey(
      access.billingAccountId,
      idempotencyKey,
    );
    if (!racedRequest) {
      throw error;
    }
    if (racedRequest.planId !== input.planId) {
      return { kind: "idempotency_key_reused" as const };
    }
    return { kind: "existing" as const, subscription: racedRequest };
  }
};

export const cancelBillingAccountSubscription = async (
  userId: string,
  billingAccountId: string,
  subscriptionId: string,
  gateway: RazorpayGateway,
) => {
  const access = await getBillingAccountAccess(
    userId,
    billingAccountId,
    "manage",
  );
  if (!("billingAccountId" in access)) {
    return { kind: "access_denied" as const, access };
  }

  const cancel = prisma.$transaction(async (transaction) => {
    await lockSubscriptionForCancellation(
      transaction,
      subscriptionId,
      access.billingAccountId,
    );
    const current = await findSubscriptionForCancellation(
      transaction,
      subscriptionId,
      access.billingAccountId,
    );
    if (!current) {
      return "not_found" as const;
    }
    if (current.status === "CANCELED") {
      return "canceled" as const;
    }
    // An unpaid request with an open order cannot be canceled. A paid
    // subscription can, and access stops immediately.
    if (
      current.status === "PENDING" &&
      (await findSubscriptionPayment(transaction, current.id))
    ) {
      return "payment_in_progress" as const;
    }
    // Fails the whole cancellation if future charges cannot be stopped.
    await stopAutopay(transaction, current.id, gateway);
    await markSubscriptionCanceled(transaction, current.id, new Date());
    await recordAuditLog(transaction, {
      actorUserId: userId,
      organizationId: access.organizationId,
      action: "subscription.canceled",
      targetType: "subscription",
      targetId: current.id,
      metadata: { from: current.status },
    });
    return "canceled" as const;
  }, { maxWait: 5_000, timeout: 30_000 });

  let outcome: Awaited<typeof cancel>;
  try {
    outcome = await cancel;
  } catch (error: unknown) {
    if (error instanceof RazorpayApiError) {
      return { kind: "provider_error" as const, error };
    }
    throw error;
  }

  if (outcome === "not_found") {
    return { kind: "subscription_not_found" as const };
  }
  if (outcome === "payment_in_progress") {
    return { kind: "payment_in_progress" as const };
  }
  return {
    kind: "canceled" as const,
    subscription: await findSubscriptionByIdOrThrow(subscriptionId),
  };
};
