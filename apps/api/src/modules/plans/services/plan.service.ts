import {
  createPlan,
  findActiveProductByKey,
  findPlanForUpdate,
  findPlans,
  findProductById,
  findProductStatus,
  updatePlan,
} from "../repositories/plan.repository.js";
import {
  getPlanUpdateConflict,
  isUniqueConstraintError,
} from "../policies/plan.policy.js";
import type {
  CreatePlanInput,
  PlanListQuery,
  UpdatePlanInput,
} from "../schemas/plan.schema.js";

const paginate = <T extends { key: string }>(plans: T[], pageSize: number) => {
  const hasMore = plans.length > pageSize;
  const page = plans.slice(0, pageSize);
  return {
    plans: page,
    pagination: {
      pageSize,
      nextCursor: hasMore ? page[page.length - 1]?.key : null,
    },
  };
};

export const getPublicPlans = async (
  productKey: string,
  query: PlanListQuery,
) => {
  const product = await findActiveProductByKey(productKey);
  if (!product) {
    return { kind: "product_not_found" as const };
  }
  const plans = await findPlans(product.id, query.cursor, query.pageSize + 1, true);
  return {
    kind: "listed" as const,
    ...paginate(plans, query.pageSize),
  };
};

export const getAdminPlans = async (
  productId: string,
  query: PlanListQuery,
) => {
  if (!(await findProductById(productId))) {
    return { kind: "product_not_found" as const };
  }
  const plans = await findPlans(productId, query.cursor, query.pageSize + 1, false);
  return {
    kind: "listed" as const,
    ...paginate(plans, query.pageSize),
  };
};

export const createAdminPlan = async (
  productId: string,
  input: CreatePlanInput,
) => {
  if (!(await findProductById(productId))) {
    return { kind: "product_not_found" as const };
  }
  try {
    return {
      kind: "created" as const,
      plan: await createPlan(productId, input),
    };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};

export const updateAdminPlan = async (
  productId: string,
  planId: string,
  input: UpdatePlanInput,
) => {
  const plan = await findPlanForUpdate(productId, planId);
  if (!plan) {
    return { kind: "plan_not_found" as const };
  }
  const conflict = getPlanUpdateConflict(plan.status, input);
  if (conflict) {
    return { kind: "conflict" as const, error: conflict };
  }
  if (input.status === "ACTIVE") {
    const product = await findProductStatus(productId);
    if (product?.status !== "ACTIVE") {
      return { kind: "product_not_active" as const };
    }
  }
  try {
    return {
      kind: "updated" as const,
      plan: await updatePlan(plan.id, input),
    };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "duplicate" as const };
    }
    throw error;
  }
};
