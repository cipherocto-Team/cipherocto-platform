import type { FastifyRequest } from "fastify";
import { authorizeBillingAccountRequest } from "../../service-auth/index.js";
import {
  createFeature as persistFeature,
  deletePlanFeature,
  findEntitlementGrants,
  findFeature,
  findFeatures,
  findPlan,
  findPlanFeatures,
  findProduct,
  findProductByKey,
  upsertPlanFeature,
} from "../repositories/entitlement.repository.js";
import {
  calculateEntitlements,
  canFeatureHaveLimit,
  isUniqueConstraintError,
} from "../policies/entitlement.policy.js";
import type {
  CreateFeatureInput,
  EntitlementListQuery,
  FeatureListQuery,
  PlanFeatureInput,
} from "../schemas/entitlement.schema.js";

const paginate = <T extends { key: string }>(items: T[], pageSize: number) => {
  const hasMore = items.length > pageSize;
  const page = items.slice(0, pageSize);
  return {
    items: page,
    pagination: {
      pageSize,
      nextCursor: hasMore ? page[page.length - 1]?.key ?? null : null,
    },
  };
};

export const listProductFeatures = async (
  productId: string,
  query: FeatureListQuery,
) => {
  const product = await findProduct(productId);
  if (!product) {
    return { kind: "product_not_found" as const };
  }
  const features = await findFeatures(product.id, query);
  const { items, pagination } = paginate(features, query.pageSize);
  return { kind: "listed" as const, features: items, pagination };
};

export const createProductFeature = async (
  productId: string,
  input: CreateFeatureInput,
) => {
  const product = await findProduct(productId);
  if (!product) {
    return { kind: "product_not_found" as const };
  }
  if (product.status === "RETIRED") {
    return { kind: "product_retired" as const };
  }
  try {
    return {
      kind: "created" as const,
      feature: await persistFeature(product.id, input),
    };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};

export const listPlanFeatures = async (productId: string, planId: string) => {
  const plan = await findPlan(productId, planId);
  if (!plan) {
    return { kind: "plan_not_found" as const };
  }
  return {
    kind: "listed" as const,
    features: await findPlanFeatures(plan.id),
  };
};

export const setPlanFeature = async (
  productId: string,
  planId: string,
  featureId: string,
  input: PlanFeatureInput,
) => {
  const [plan, feature] = await Promise.all([
    findPlan(productId, planId),
    findFeature(productId, featureId),
  ]);
  if (!plan) {
    return { kind: "plan_not_found" as const };
  }
  if (!feature) {
    return { kind: "feature_not_found" as const };
  }
  if (plan.status === "RETIRED") {
    return { kind: "plan_retired" as const };
  }
  if (!canFeatureHaveLimit(feature.type, input.limitValue)) {
    return { kind: "boolean_feature_cannot_have_limit" as const };
  }
  const mapping = await upsertPlanFeature(plan.id, feature.id, input);
  return {
    kind: "updated" as const,
    feature: mapping.feature,
    limitValue: mapping.limitValue,
  };
};

export const removePlanFeature = async (
  productId: string,
  planId: string,
  featureId: string,
) => {
  const plan = await findPlan(productId, planId);
  if (!plan) {
    return { kind: "plan_not_found" as const };
  }
  if (plan.status === "RETIRED") {
    return { kind: "plan_retired" as const };
  }
  const deleted = await deletePlanFeature(plan.id, featureId);
  if (deleted.count !== 1) {
    return { kind: "plan_feature_not_found" as const };
  }
  return { kind: "deleted" as const };
};

export const getBillingAccountEntitlements = async (
  request: FastifyRequest,
  billingAccountId: string,
  query: EntitlementListQuery,
) => {
  const access = await authorizeBillingAccountRequest(
    request,
    billingAccountId,
    query.productKey,
    "entitlements:read",
  );
  if (!("billingAccountId" in access)) {
    return {
      kind: "access_denied" as const,
      statusCode: access.statusCode,
      error: access.error,
    };
  }

  const product = await findProductByKey(query.productKey);
  if (!product) {
    return { kind: "product_not_found" as const };
  }

  const now = new Date();
  const featureQuery = await findFeatures(product.id, query);
  const hasMore = featureQuery.length > query.pageSize;
  const features = featureQuery.slice(0, query.pageSize);
  const grants = features.length
    ? await findEntitlementGrants(
        features.map(({ id }) => id),
        access.billingAccountId,
        now,
      )
    : [];
  return {
    kind: "listed" as const,
    productKey: product.key,
    entitlements: calculateEntitlements(features, grants),
    pagination: {
      pageSize: query.pageSize,
      nextCursor: hasMore ? features[features.length - 1]?.key ?? null : null,
    },
  };
};
