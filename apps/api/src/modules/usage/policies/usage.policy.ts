import type {
  ExistingUsage,
  UsageMeter,
  UsageMeterFeature,
  UsageMeterGrant,
} from "../types/usage.types.js";

export const resolveUsageMeter = (
  feature: UsageMeterFeature | null,
  grants: UsageMeterGrant[],
): UsageMeter => {
  if (!feature) {
    return { error: "feature_not_found" };
  }
  if (feature.type !== "LIMIT") {
    return { error: "feature_not_metered" };
  }
  if (grants.length === 0) {
    return { error: "entitlement_not_active" };
  }

  const hasUnlimitedGrant = grants.some(({ limitValue }) => limitValue === null);
  const limit = hasUnlimitedGrant
    ? null
    : grants.reduce(
        (maximum, { limitValue }) => Math.max(maximum, limitValue ?? 0),
        0,
      );
  const winningGrants = hasUnlimitedGrant
    ? grants.filter(({ limitValue }) => limitValue === null)
    : grants.filter(({ limitValue }) => limitValue === limit);
  const periodGrant = winningGrants.reduce((latest, grant) =>
    grant.expiresAt > latest.expiresAt ||
    (grant.expiresAt.getTime() === latest.expiresAt.getTime() &&
      grant.startsAt > latest.startsAt)
      ? grant
      : latest,
  );

  return {
    featureId: feature.id,
    featureKey: feature.key,
    limit,
    periodStartsAt: periodGrant.startsAt,
    periodEndsAt: periodGrant.expiresAt,
  };
};

export const isSameUsageRequest = (
  existing: ExistingUsage,
  productKey: string,
  featureKey: string,
  quantity: number,
): boolean =>
  existing.feature.key === featureKey &&
  existing.feature.product.key === productKey &&
  existing.quantity === quantity;
