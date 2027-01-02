export type MembershipRole = "OWNER" | "ADMIN" | "MEMBER";

export type MembershipOperationError =
  | "organization_not_found"
  | "member_not_found"
  | "forbidden"
  | "owner_role_protected"
  | "owner_cannot_leave"
  | "already_owner"
  | "membership_changed_retry";

export type MembershipRoleChangeResult =
  | { kind: "updated" }
  | { kind: "error"; error: MembershipOperationError };

export type MembershipRemovalResult =
  | { kind: "removed" }
  | { kind: "error"; error: MembershipOperationError };

export type OwnershipTransferResult =
  | { kind: "transferred" }
  | { kind: "error"; error: MembershipOperationError };
