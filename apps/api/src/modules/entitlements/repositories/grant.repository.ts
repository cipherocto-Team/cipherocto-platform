import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import type { GrantListQuery } from "../schemas/grant.schema.js";

const grantSelect = {
  id: true,
  type: true,
  reason: true,
  startsAt: true,
  expiresAt: true,
  revokedAt: true,
  product: { select: { key: true } },
  entitlements: {
    select: { limitValue: true, feature: { select: { key: true } } },
    orderBy: { feature: { key: "asc" as const } },
  },
} as const;

export const findPlanForTrial = (planId: string) =>
  prisma.plan.findUnique({
    where: { id: planId },
    select: {
      status: true,
      productId: true,
      product: { select: { status: true } },
      features: { select: { featureId: true, limitValue: true } },
    },
  });

export const findProductForGrant = (key: string, featureKeys: string[]) =>
  prisma.product.findUnique({
    where: { key },
    select: {
      id: true,
      features: {
        where: { key: { in: featureKeys } },
        select: { id: true, key: true, type: true },
      },
    },
  });

export const findBillingAccountForGrant = (billingAccountId: string) =>
  prisma.billingAccount.findUnique({
    where: { id: billingAccountId },
    select: { id: true, organizationId: true },
  });

export const createGrant = (
  transaction: Prisma.TransactionClient,
  data: Omit<Prisma.AccessGrantUncheckedCreateInput, "entitlements">,
  features: Array<{ featureId: string; limitValue: number | null }>,
) =>
  transaction.accessGrant.create({
    data: {
      ...data,
      entitlements: {
        create: features.map(({ featureId, limitValue }) => ({
          featureId,
          limitValue,
          startsAt: data.startsAt,
          expiresAt: data.expiresAt,
        })),
      },
    },
    select: grantSelect,
  });

export const findGrants = (billingAccountId: string, query: GrantListQuery) =>
  prisma.accessGrant.findMany({
    where: {
      billingAccountId,
      ...(query.cursor ? { id: { gt: query.cursor } } : {}),
    },
    select: grantSelect,
    orderBy: { id: "asc" },
    take: query.pageSize + 1,
  });

export const findGrant = (
  transaction: Prisma.TransactionClient,
  billingAccountId: string,
  grantId: string,
) =>
  transaction.accessGrant.findFirst({
    where: { id: grantId, billingAccountId },
    select: { id: true },
  });

export const revokeGrant = (
  transaction: Prisma.TransactionClient,
  grantId: string,
  revokedAt: Date,
) =>
  transaction.accessGrant.updateMany({
    where: { id: grantId, revokedAt: null },
    data: { revokedAt },
  });
