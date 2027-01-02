export type AuditAction =
  | "organization.created"
  | "organization.updated"
  | "organization.ownership_transferred"
  | "member.role_changed"
  | "member.removed"
  | "invitation.created"
  | "invitation.resent"
  | "invitation.revoked"
  | "invitation.accepted"
  | "subscription.requested"
  | "subscription.canceled"
  | "subscription.activated"
  | "subscription.renewed"
  | "subscription.past_due"
  | "autopay.enabled"
  | "autopay.disabled"
  | "trial.started"
  | "grant.created"
  | "grant.revoked"
  | "payment.captured_after_cancel"
  | "payment.order_created"
  | "product.created"
  | "product.updated"
  | "product.config_updated"
  | "device.revoked"
  | "application.created"
  | "application.updated"
  | "plan.created"
  | "plan.updated"
  | "feature.created"
  | "plan_feature.set"
  | "plan_feature.removed"
  | "service_client.created"
  | "service_client.revoked";

export type AuditEntry = {
  // null means the system acted, for example on a payment webhook.
  actorUserId: string | null;
  organizationId?: string | null;
  action: AuditAction;
  targetType: string;
  targetId: string;
  // Never put secrets, tokens or email addresses here.
  metadata?: Record<string, string | number | boolean | string[] | null>;
};
