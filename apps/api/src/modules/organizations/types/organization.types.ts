export type OrganizationRole = "OWNER" | "ADMIN" | "MEMBER";

export type OrganizationSummary = {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
};

export type OrganizationWithRole = OrganizationSummary & {
  role: OrganizationRole;
};

export type OrganizationMembershipRecord = {
  userId: string;
  role: OrganizationRole;
  organization: OrganizationSummary;
};
