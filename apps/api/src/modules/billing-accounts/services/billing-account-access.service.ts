import {
  findBillingAccount,
  findOrganizationMembershipRole,
} from "../repositories/billing-account.repository.js";
import {
  canReadOrganizationBillingAccount,
  canUseOrganizationEntitlements,
  canWriteOrganizationBillingAccount,
} from "../policies/billing-account.policy.js";
import type {
  BillingAccountAccess,
  BillingAccountAction,
} from "../types/billing-account.types.js";

export const getBillingAccountAccess = async (
  userId: string,
  billingAccountId: string,
  action: BillingAccountAction,
): Promise<BillingAccountAccess> => {
  const billingAccount = await findBillingAccount(billingAccountId);
  if (!billingAccount) {
    return { statusCode: 404, error: "billing_account_not_found" };
  }

  if (billingAccount.type === "PERSONAL") {
    return billingAccount.userId === userId
      ? { billingAccountId: billingAccount.id, organizationId: null }
      : { statusCode: 404, error: "billing_account_not_found" };
  }

  if (!billingAccount.organizationId) {
    throw new Error("Organization billing account is missing its organization");
  }

  const membership = await findOrganizationMembershipRole(
    billingAccount.organizationId,
    userId,
  );
  if (!membership) {
    return { statusCode: 404, error: "billing_account_not_found" };
  }

  const isAllowed = {
    use: canUseOrganizationEntitlements,
    read: canReadOrganizationBillingAccount,
    manage: canWriteOrganizationBillingAccount,
  }[action];
  if (!isAllowed(membership.role)) {
    return { statusCode: 403, error: "forbidden" };
  }
  return {
    billingAccountId: billingAccount.id,
    organizationId: billingAccount.organizationId,
  };
};
