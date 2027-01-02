export type OrganizationRole = "OWNER" | "ADMIN" | "MEMBER";

export type BillingAccountAction = "use" | "read" | "manage";

export type BillingAccountAccess =
  | { billingAccountId: string; organizationId: string | null }
  | { statusCode: 403 | 404; error: string };

export type BillingAccountSummary = {
  id: string;
  type: "PERSONAL" | "ORGANIZATION";
  createdAt: Date;
  updatedAt: Date;
};
