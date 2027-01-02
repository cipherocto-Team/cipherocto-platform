import { hasPermission } from "../../../common/authorization/permissions.js";
import type { MembershipRole } from "../types/membership.types.js";

export const canChangeMemberRole = (actorRole: MembershipRole): boolean =>
  hasPermission(actorRole, "members.update_role");

export const getMemberRemovalError = (
  actorRole: MembershipRole,
  targetRole: MembershipRole,
  isLeavingOrganization: boolean,
): "forbidden" | "owner_cannot_leave" | "owner_role_protected" | null => {
  if (isLeavingOrganization && actorRole === "OWNER") {
    return "owner_cannot_leave";
  }
  if (
    !isLeavingOrganization &&
    (!hasPermission(actorRole, "members.remove") ||
      (actorRole === "ADMIN" && targetRole !== "MEMBER"))
  ) {
    return "forbidden";
  }
  if (targetRole === "OWNER") {
    return "owner_role_protected";
  }
  return null;
};
