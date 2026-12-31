export type InvitationRole = "OWNER" | "ADMIN" | "MEMBER";

export type InvitationError =
  | "organization_not_found"
  | "invitation_not_found"
  | "forbidden"
  | "already_a_member"
  | "invitation_already_pending"
  | "invitation_email_delivery_failed";

export type InvitationSummary = {
  id: string;
  email: string;
  role: InvitationRole;
  expiresAt: Date;
};
