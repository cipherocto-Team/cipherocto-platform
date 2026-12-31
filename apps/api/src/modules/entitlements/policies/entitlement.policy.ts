import type {
  EntitlementFeature,
  EntitlementGrant,
  EntitlementView,
  FeatureType,
} from "../types/entitlement.types.js";

export const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

export const canFeatureHaveLimit = (
  featureType: FeatureType,
  limitValue: number | null,
): boolean => featureType !== "BOOLEAN" || limitValue === null;

export const calculateEntitlements = (
  features: EntitlementFeature[],
  grants: EntitlementGrant[],
): EntitlementView[] => {
  const grantsByFeature = new Map<string, EntitlementGrant[]>();
  for (const grant of grants) {
    const featureGrants = grantsByFeature.get(grant.featureId) ?? [];
    featureGrants.push(grant);
    grantsByFeature.set(grant.featureId, featureGrants);
  }

  return features.map((feature) => {
    const featureGrants = grantsByFeature.get(feature.id) ?? [];
    const hasUnlimitedGrant =
      feature.type === "LIMIT" &&
      featureGrants.some(({ limitValue }) => limitValue === null);
    const maxLimit = featureGrants.reduce<number | null>(
      (currentMax, grant) =>
        grant.limitValue === null
          ? currentMax
          : Math.max(currentMax ?? 0, grant.limitValue),
      null,
    );
    const relevantGrants =
      feature.type === "BOOLEAN"
        ? featureGrants
        : hasUnlimitedGrant
          ? featureGrants.filter(({ limitValue }) => limitValue === null)
          : featureGrants.filter(({ limitValue }) => limitValue === maxLimit);
    const expiresAt = relevantGrants.reduce<Date | null>(
      (latest, grant) =>
        latest === null || grant.expiresAt > latest ? grant.expiresAt : latest,
      null,
    );

    return {
      key: feature.key,
      name: feature.name,
      type: feature.type,
      enabled: featureGrants.length > 0,
      limit:
        feature.type === "BOOLEAN"
          ? null
          : hasUnlimitedGrant
            ? null
            : maxLimit,
      expiresAt,
    };
  });
};
