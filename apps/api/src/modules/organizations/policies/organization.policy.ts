import type { OrganizationMembershipRecord } from "../types/organization.types.js";

export const canReadOrganization = (
  membership: OrganizationMembershipRecord | null,
  userId: string,
): membership is OrganizationMembershipRecord =>
  membership !== null && membership.userId === userId;
