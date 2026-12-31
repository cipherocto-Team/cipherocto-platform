import {
  createOrganizationWithOwner,
  findOrganizationMembershipForUser,
  listOrganizationMembershipsForUser,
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
): Promise<{ organization: OrganizationSummary; role: OrganizationRole } | null> => {
  const membership = await findOrganizationMembershipForUser(
    organizationId,
    userId,
  );
  if (!canReadOrganization(membership, userId)) {
    return null;
  }

  return {
    organization: membership.organization,
    role: membership.role,
  };
};
