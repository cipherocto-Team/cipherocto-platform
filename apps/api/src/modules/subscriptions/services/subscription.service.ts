import { prisma } from "../../../infrastructure/database/prisma.js";
import {
  createSubscription as persistSubscription,
  findBillingAccount,
  findOrganizationMembership,
  findPlanForSubscription,
  findSubscriptionByIdempotencyKey,
  findSubscriptionByIdOrThrow,
  findSubscriptionForCancellation,
  findSubscriptionPayment,
  findSubscriptions,
  lockSubscriptionForCancellation,
  markSubscriptionCanceled,
} from "../repositories/subscription.repository.js";
import {
  getOrganizationBillingAccessError,
  isUniqueConstraintError,
} from "../policies/subscription.policy.js";
import type {
  CreateSubscriptionInput,
  ListSubscriptionsQuery,
} from "../schemas/subscription.schema.js";
import type {
  BillingAccountAccess,
  BillingAccountAction,
} from "../types/subscription.types.js";

export const getBillingAccountAccess = async (
  userId: string,
  billingAccountId: string,
  action: BillingAccountAction,
): Promise<BillingAccountAccess> => {
  const billingAccount = await findBillingAccount(billingAccountId);
  if (!billingAccount) {
    return { statusCode: 404, error: "billing_account_not_found" };
  }

  if (billingAccount.type === "PERSONAL") {
    return billingAccount.userId === userId
      ? { billingAccountId: billingAccount.id }
      : { statusCode: 404, error: "billing_account_not_found" };
  }

  if (!billingAccount.organizationId) {
    throw new Error("Organization billing account is missing its organization");
  }

  const membership = await findOrganizationMembership(
    billingAccount.organizationId,
    userId,
  );
  if (!membership) {
    return { statusCode: 404, error: "billing_account_not_found" };
  }

  const accessError = getOrganizationBillingAccessError(
    membership.role,
    action,
  );
  if (accessError) {
    return { statusCode: 403, error: accessError };
  }
  return { billingAccountId: billingAccount.id };
};

const paginate = <T extends { id: string }>(items: T[], pageSize: number) => {
  const hasMore = items.length > pageSize;
  const page = items.slice(0, pageSize);
  return {
    items: page,
    pagination: {
      pageSize,
      nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
    },
  };
};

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
  const { items, pagination } = paginate(subscriptions, query.pageSize);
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
      subscription: await persistSubscription(
        access.billingAccountId,
        userId,
        idempotencyKey,
        plan.id,
        plan.amountMinor,
        plan.currencyCode,
        plan.billingInterval,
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
) => {
  const access = await getBillingAccountAccess(
    userId,
    billingAccountId,
    "manage",
  );
  if (!("billingAccountId" in access)) {
    return { kind: "access_denied" as const, access };
  }

  const outcome = await prisma.$transaction(async (transaction) => {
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
    if (current.status !== "PENDING") {
      return "not_pending" as const;
    }

    const payment = await findSubscriptionPayment(transaction, current.id);
    if (payment) {
      return "payment_in_progress" as const;
    }
    await markSubscriptionCanceled(transaction, current.id, new Date());
    return "canceled" as const;
  });

  if (outcome === "not_found") {
    return { kind: "subscription_not_found" as const };
  }
  if (outcome === "payment_in_progress") {
    return { kind: "payment_in_progress" as const };
  }
  if (outcome === "not_pending") {
    return { kind: "subscription_not_pending" as const };
  }
  return {
    kind: "canceled" as const,
    subscription: await findSubscriptionByIdOrThrow(subscriptionId),
  };
};
