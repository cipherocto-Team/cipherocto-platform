import { hasPermission } from "../../../common/authorization/permissions.js";
import {
  createOrganizationWithOwner,
  findOrganizationMembershipForUser,
  listOrganizationMembershipsForUser,
  updateOrganizationName,
} from "../repositories/organization.repository.js";
import { canReadOrganization } from "../policies/organization.policy.js";
import type { CreateOrganizationInput } from "../schemas/organization.schema.js";
import type {
  OrganizationRole,
  OrganizationSummary,
  OrganizationWithRole,
} from "../types/organization.types.js";
import { withAuditLog } from "../../audit-logs/index.js";

export const createOrganization = async (
  userId: string,
  input: CreateOrganizationInput,
) => {
  const organization = await withAuditLog(
    (db) => createOrganizationWithOwner(db, input.name, userId),
    (result) => ({
      actorUserId: userId,
      organizationId: result.id,
      action: "organization.created",
      targetType: "organization",
      targetId: result.id,
    }),
  );
  return { organization, role: "OWNER" as const };
};

export const listOrganizationsForUser = async (
  userId: string,
): Promise<OrganizationWithRole[]> => {
  const memberships = await listOrganizationMembershipsForUser(userId);
  return memberships.map(({ organization, role }) => ({
    ...organization,
    role,
  }));
};

export const getOrganizationForUser = async (
  userId: string,
  organizationId: string,
): Promise<{
  organization: OrganizationSummary;
  role: OrganizationRole;
  billingAccountId: string | null;
} | null> => {
  const membership = await findOrganizationMembershipForUser(
    organizationId,
    userId,
  );
  if (!canReadOrganization(membership, userId)) {
    return null;
  }

  // Members need the ID to check entitlements; billing details stay restricted.
  const { billingAccount, ...organization } = membership.organization;
  return {
    organization,
    role: membership.role,
    billingAccountId: billingAccount?.id ?? null,
  };
};

export const updateOrganization = async (
  userId: string,
  organizationId: string,
  input: CreateOrganizationInput,
) => {
  const membership = await getOrganizationForUser(userId, organizationId);
  if (!membership) {
    return { kind: "organization_not_found" as const };
  }
  if (!hasPermission(membership.role, "organization.update")) {
    return { kind: "forbidden" as const };
  }
  const organization = await withAuditLog(
    (db) => updateOrganizationName(db, organizationId, input.name),
    () => ({
      actorUserId: userId,
      organizationId,
      action: "organization.updated",
      targetType: "organization",
      targetId: organizationId,
      metadata: { fields: Object.keys(input) },
    }),
  );
  return { kind: "updated" as const, organization };
};
