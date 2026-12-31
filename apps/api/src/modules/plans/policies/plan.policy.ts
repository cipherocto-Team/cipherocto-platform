import type { UpdatePlanInput } from "../schemas/plan.schema.js";
import type { PlanStatus } from "../types/plan.types.js";

export const getPlanUpdateConflict = (
  currentStatus: PlanStatus,
  input: UpdatePlanInput,
): "plan_cannot_return_to_draft" | "plan_pricing_locked" | null => {
  if (currentStatus !== "DRAFT" && input.status === "DRAFT") {
    return "plan_cannot_return_to_draft";
  }
  const changesPricing =
    input.amountMinor !== undefined ||
    input.currencyCode !== undefined ||
    input.billingInterval !== undefined;
  if (currentStatus !== "DRAFT" && changesPricing) {
    return "plan_pricing_locked";
  }
  return null;
};
