import { prisma } from "../../../infrastructure/database/prisma.js";
import { activeGrantFilter } from "../../subscriptions/index.js";

export const findProductFeaturesForOffline = (productKey: string) =>
  prisma.feature.findMany({
    where: { product: { key: productKey, status: "ACTIVE" } },
    select: { id: true, key: true, name: true, type: true },
    orderBy: { key: "asc" },
  });

export const findOfflineGrants = (
  featureIds: string[],
  billingAccountId: string,
  now: Date,
) =>
  prisma.entitlement.findMany({
    where: {
      featureId: { in: featureIds },
      ...activeGrantFilter(billingAccountId, now),
    },
    select: {
      featureId: true,
      limitValue: true,
      expiresAt: true,
      subscription: { select: { graceEndsAt: true } },
    },
  });
