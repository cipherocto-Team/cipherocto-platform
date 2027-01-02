import type { KeyObject } from "node:crypto";
import { signOfflineToken } from "../../../infrastructure/signing/offline-token.js";
import { getBillingAccountAccess } from "../../billing-accounts/index.js";
import { getActiveDevice } from "../../devices/index.js";
import { calculateEntitlements } from "../policies/entitlement.policy.js";
import {
  findOfflineGrants,
  findProductFeaturesForOffline,
} from "../repositories/offline.repository.js";
import type { OfflineTokenQuery } from "../schemas/offline.schema.js";

const OFFLINE_DAYS = 14;

const seconds = (date: Date): number => Math.floor(date.getTime() / 1000);

export const issueOfflineToken = async (
  userId: string,
  query: OfflineTokenQuery,
  key: KeyObject,
) => {
  const access = await getBillingAccountAccess(
    userId,
    query.billingAccountId,
    "read",
  );
  if (!("billingAccountId" in access)) {
    return { kind: "access_denied" as const, access };
  }
  const device = await getActiveDevice(userId, query.deviceId);
  if (!device || device.productKey !== query.productKey) {
    return { kind: "device_not_found" as const };
  }

  const now = new Date();
  const limit = new Date(now.getTime() + OFFLINE_DAYS * 86_400_000);
  const features = await findProductFeaturesForOffline(query.productKey);
  const grants = await findOfflineGrants(
    features.map(({ id }) => id),
    access.billingAccountId,
    now,
  );
  const entitlements = calculateEntitlements(
    features,
    // A grace period counts as paid time here, as it does online.
    grants.map(({ featureId, limitValue, expiresAt, subscription }) => {
      const graceEndsAt = subscription?.graceEndsAt;
      return {
        featureId,
        limitValue,
        expiresAt:
          graceEndsAt && graceEndsAt > expiresAt ? graceEndsAt : expiresAt,
      };
    }),
  );

  const token = signOfflineToken(key, {
    iss: "cipherocto-core",
    aud: query.productKey,
    sub: userId,
    billingAccountId: access.billingAccountId,
    installationId: device.installationId,
    iat: seconds(now),
    exp: seconds(limit),
    features: entitlements.map((feature) => ({
      key: feature.key,
      enabled: feature.enabled,
      limit: feature.limit,
      // The app must stop using a feature at whichever comes first.
      validUntil: feature.expiresAt
        ? seconds(feature.expiresAt < limit ? feature.expiresAt : limit)
        : null,
    })),
  });
  return { kind: "issued" as const, token, expiresAt: limit };
};
