import type {
  BillingAccountAction,
  OrganizationBillingRole,
} from "../types/subscription.types.js";

export const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

export const getOrganizationBillingAccessError = (
  role: OrganizationBillingRole,
  action: BillingAccountAction,
): "forbidden" | null => {
  if (role === "MEMBER" || (action === "manage" && role !== "OWNER")) {
    return "forbidden";
  }
  return null;
};
