export type UsageMeterError =
  | "feature_not_found"
  | "feature_not_metered"
  | "entitlement_not_active";

export type UsageMeter =
  | { error: UsageMeterError }
  | {
      featureId: string;
      featureKey: string;
      limit: number | null;
      periodStartsAt: Date;
      periodEndsAt: Date;
    };

export type UsageMeterFeature = {
  id: string;
  key: string;
  type: "BOOLEAN" | "LIMIT";
};

export type UsageMeterGrant = {
  limitValue: number | null;
  startsAt: Date;
  expiresAt: Date;
};

export type ExistingUsage = {
  id: string;
  quantity: number;
  periodStartsAt: Date;
  periodEndsAt: Date;
  createdAt: Date;
  feature: { key: string; product: { key: string } };
};
