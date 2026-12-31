export type FeatureType = "BOOLEAN" | "LIMIT";

export type EntitlementFeature = {
  id: string;
  key: string;
  name: string;
  type: FeatureType;
};

export type EntitlementGrant = {
  featureId: string;
  limitValue: number | null;
  expiresAt: Date;
};

export type EntitlementView = {
  key: string;
  name: string;
  type: FeatureType;
  enabled: boolean;
  limit: number | null;
  expiresAt: Date | null;
};
