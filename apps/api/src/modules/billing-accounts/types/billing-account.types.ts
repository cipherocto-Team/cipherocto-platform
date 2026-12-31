export type OrganizationRole = "OWNER" | "ADMIN" | "MEMBER";

export type BillingAccountSummary = {
  id: string;
  type: "PERSONAL" | "ORGANIZATION";
  createdAt: Date;
  updatedAt: Date;
};
