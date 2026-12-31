import {
  findOrganizationBillingAccount,
  findOrganizationMembershipRole,
  findPersonalBillingAccount,
  upsertOrganizationBillingAccount,
  upsertPersonalBillingAccount,
} from "../repositories/billing-account.repository.js";
import {
  canReadOrganizationBillingAccount,
  canWriteOrganizationBillingAccount,
} from "../policies/billing-account.policy.js";

export const getPersonalBillingAccount = (userId: string) =>
  findPersonalBillingAccount(userId);

export const ensurePersonalBillingAccount = (userId: string) =>
  upsertPersonalBillingAccount(userId);

export const getOrganizationBillingAccount = async (
  organizationId: string,
  userId: string,
) => {
  const membership = await findOrganizationMembershipRole(
    organizationId,
    userId,
  );
  if (!membership) {
    return { kind: "organization_not_found" as const };
  }
  if (!canReadOrganizationBillingAccount(membership.role)) {
    return { kind: "forbidden" as const };
  }

  return {
    kind: "found" as const,
    billingAccount: await findOrganizationBillingAccount(organizationId),
  };
};

export const canEnsureOrganizationBillingAccount = async (
  organizationId: string,
  userId: string,
) => {
  const membership = await findOrganizationMembershipRole(
    organizationId,
    userId,
  );
  if (!membership) {
    return { kind: "organization_not_found" as const };
  }
  return canWriteOrganizationBillingAccount(membership.role)
    ? { kind: "allowed" as const }
    : { kind: "forbidden" as const };
};

export const ensureOrganizationBillingAccount = (organizationId: string) =>
  upsertOrganizationBillingAccount(organizationId);
