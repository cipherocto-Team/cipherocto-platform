import { isUniqueConstraintError } from "../../../common/errors/unique-constraint.js";
import { paginate } from "../../../common/pagination/paginate.js";
import { recordAuditLog, withAuditLog } from "../../audit-logs/index.js";
import { findPaidSubscriptionForProduct } from "../../subscriptions/index.js";
import { canFeatureHaveLimit } from "../policies/entitlement.policy.js";
import {
  createGrant,
  findBillingAccountForGrant,
  findGrant,
  findGrants,
  findPlanForTrial,
  findProductForGrant,
  revokeGrant,
} from "../repositories/grant.repository.js";
import type {
  CreateGrantInput,
  GrantListQuery,
} from "../schemas/grant.schema.js";

const TRIAL_DAYS = 14;

export const startTrial = async (
  actorUserId: string,
  access: { billingAccountId: string; organizationId: string | null },
  planId: string,
) => {
  const plan = await findPlanForTrial(planId);
  if (!plan || plan.status !== "ACTIVE" || plan.product.status !== "ACTIVE") {
    return { kind: "plan_not_found" as const };
  }
  if (plan.features.length === 0) {
    return { kind: "plan_has_no_features" as const };
  }
  if (
    await findPaidSubscriptionForProduct(
      access.billingAccountId,
      plan.productId,
    )
  ) {
    return { kind: "trial_not_available" as const };
  }

  const startsAt = new Date();
  const expiresAt = new Date(startsAt.getTime() + TRIAL_DAYS * 86_400_000);
  try {
    const grant = await withAuditLog(
      (db) =>
        createGrant(
          db,
          {
            billingAccountId: access.billingAccountId,
            productId: plan.productId,
            trialProductId: plan.productId,
            type: "TRIAL",
            createdByUserId: actorUserId,
            startsAt,
            expiresAt,
          },
          plan.features,
        ),
      (result) => ({
        actorUserId,
        organizationId: access.organizationId,
        action: "trial.started",
        targetType: "access_grant",
        targetId: result.id,
        metadata: { planId },
      }),
    );
    return { kind: "created" as const, grant };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "trial_already_used" as const };
    }
    throw error;
  }
};

export const createAdminGrant = async (
  actorUserId: string,
  billingAccountId: string,
  input: CreateGrantInput,
) => {
  const account = await findBillingAccountForGrant(billingAccountId);
  if (!account) {
    return { kind: "billing_account_not_found" as const };
  }
  const product = await findProductForGrant(
    input.productKey,
    input.features.map(({ featureKey }) => featureKey),
  );
  if (!product) {
    return { kind: "product_not_found" as const };
  }

  const features: Array<{ featureId: string; limitValue: number | null }> = [];
  for (const { featureKey, limitValue } of input.features) {
    const feature = product.features.find(({ key }) => key === featureKey);
    if (!feature) {
      return { kind: "feature_not_found" as const };
    }
    if (!canFeatureHaveLimit(feature.type, limitValue)) {
      return { kind: "boolean_feature_cannot_have_limit" as const };
    }
    features.push({ featureId: feature.id, limitValue });
  }

  const grant = await withAuditLog(
    (db) =>
      createGrant(
        db,
        {
          billingAccountId,
          productId: product.id,
          type: "ADMIN",
          reason: input.reason,
          createdByUserId: actorUserId,
          startsAt: new Date(),
          expiresAt: input.expiresAt,
        },
        features,
      ),
    (result) => ({
      actorUserId,
      organizationId: account.organizationId,
      action: "grant.created",
      targetType: "access_grant",
      targetId: result.id,
    }),
  );
  return { kind: "created" as const, grant };
};

export const listAdminGrants = async (
  billingAccountId: string,
  query: GrantListQuery,
) => {
  const grants = await findGrants(billingAccountId, query);
  const { items, pagination } = paginate(
    grants,
    query.pageSize,
    (grant) => grant.id,
  );
  return { grants: items, pagination };
};

// Also ends a trial early. Revoking twice is harmless.
export const revokeAdminGrant = async (
  actorUserId: string,
  billingAccountId: string,
  grantId: string,
) => {
  const account = await findBillingAccountForGrant(billingAccountId);
  if (!account) {
    return { kind: "billing_account_not_found" as const };
  }
  return withAuditLog(
    async (db) => {
      const grant = await findGrant(db, billingAccountId, grantId);
      if (!grant) {
        return { kind: "grant_not_found" as const };
      }
      const revoked = await revokeGrant(db, grant.id, new Date());
      if (revoked.count === 1) {
        await recordAuditLog(db, {
          actorUserId,
          organizationId: account.organizationId,
          action: "grant.revoked",
          targetType: "access_grant",
          targetId: grant.id,
        });
      }
      return { kind: "revoked" as const };
    },
    () => null,
  );
};
