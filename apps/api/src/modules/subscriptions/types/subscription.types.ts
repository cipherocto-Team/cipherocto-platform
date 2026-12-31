export type BillingAccountAction = "read" | "manage";

export type BillingAccountAccess =
  | { billingAccountId: string }
  | { statusCode: 403 | 404; error: string };

export type OrganizationBillingRole = "OWNER" | "ADMIN" | "MEMBER";
