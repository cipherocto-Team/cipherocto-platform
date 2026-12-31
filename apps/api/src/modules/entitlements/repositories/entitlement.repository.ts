import { prisma } from "../../../infrastructure/database/prisma.js";
import type {
  CreateFeatureInput,
  EntitlementListQuery,
  FeatureListQuery,
  PlanFeatureInput,
} from "../schemas/entitlement.schema.js";
import type { Prisma } from "../../../generated/prisma/client.js";

export const findProduct = (productId: string) =>
  prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, status: true },
  });

export const findProductByKey = (key: string) =>
  prisma.product.findUnique({
    where: { key },
    select: { id: true, key: true },
  });

export const findFeatures = (
  productId: string,
  query: FeatureListQuery | EntitlementListQuery,
) =>
  prisma.feature.findMany({
    where: {
      productId,
      ...(query.cursor ? { key: { gt: query.cursor } } : {}),
    },
    select: {
      id: true,
      key: true,
      name: true,
      description: true,
      type: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { key: "asc" },
    take: query.pageSize + 1,
  });

export const createFeature = (
  productId: string, input: CreateFeatureInput,
  db: Prisma.TransactionClient = prisma,
) =>
  db.feature.create({
    data: {
      ...input,
      description: input.description ?? null,
      productId,
    },
  });

export const findPlan = (productId: string, planId: string) =>
  prisma.plan.findFirst({
    where: { id: planId, productId },
    select: { id: true, status: true },
  });

export const findFeature = (productId: string, featureId: string) =>
  prisma.feature.findFirst({
    where: { id: featureId, productId },
    select: { id: true, type: true },
  });

export const findPlanFeatures = (planId: string) =>
  prisma.planFeature.findMany({
    where: { planId },
    select: {
      limitValue: true,
      feature: { select: { id: true, key: true, name: true, type: true } },
    },
    orderBy: { feature: { key: "asc" } },
  });

export const upsertPlanFeature = (
  planId: string,
  featureId: string,
  input: PlanFeatureInput,
  db: Prisma.TransactionClient = prisma,
) =>
  db.planFeature.upsert({
    where: { planId_featureId: { planId, featureId } },
    create: { planId, featureId, limitValue: input.limitValue },
    update: { limitValue: input.limitValue },
    select: {
      limitValue: true,
      feature: { select: { id: true, key: true, name: true, type: true } },
    },
  });

export const deletePlanFeature = (
  planId: string, featureId: string,
  db: Prisma.TransactionClient = prisma,
) =>
  db.planFeature.deleteMany({ where: { planId, featureId } });

export const findEntitlementGrants = (
  featureIds: string[],
  billingAccountId: string,
  now: Date,
) =>
  prisma.entitlement.findMany({
    where: {
      featureId: { in: featureIds },
      startsAt: { lte: now },
      expiresAt: { gt: now },
      subscription: {
        billingAccountId,
        status: "ACTIVE",
        currentPeriodStartsAt: { lte: now },
        currentPeriodEndsAt: { gt: now },
      },
    },
    select: { featureId: true, limitValue: true, expiresAt: true },
  });
