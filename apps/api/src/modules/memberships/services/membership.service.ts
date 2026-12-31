import {
  deleteMembership,
  findActorMembership,
  findMembershipRole,
  findOrganizationMembers,
  updateMembershipRole,
  withMembershipTransaction,
} from "../repositories/membership.repository.js";
import {
  canChangeMemberRole,
  getMemberRemovalError,
} from "../policies/membership.policy.js";
import type {
  MembershipRemovalResult,
  MembershipRoleChangeResult,
} from "../types/membership.types.js";
import { paginate } from "../../../common/pagination/paginate.js";
import { recordAuditLog } from "../../audit-logs/index.js";

export const listMembersForUser = async (
  organizationId: string,
  actorUserId: string,
  cursor: string | undefined,
  pageSize: number,
) => {
  const actorMembership = await findActorMembership(
    organizationId,
    actorUserId,
  );
  if (!actorMembership) {
    return { kind: "organization_not_found" as const };
  }

  const memberships = await findOrganizationMembers(
    organizationId,
    cursor,
    pageSize,
  );
  const { items, pagination } = paginate(
    memberships,
    pageSize,
    (membership) => membership.user.id,
  );
  return {
    kind: "listed" as const,
    members: items.map(({ role, createdAt, user }) => ({
      userId: user.id,
      name: user.name,
      email: user.email,
      role,
      joinedAt: createdAt,
    })),
    pagination,
  };
};

export const changeMemberRole = async (
  organizationId: string,
  actorUserId: string,
  userId: string,
  role: "ADMIN" | "MEMBER",
): Promise<MembershipRoleChangeResult> =>
  withMembershipTransaction(async (transaction) => {
    const actorMembership = await findMembershipRole(
      transaction,
      organizationId,
      actorUserId,
    );
    if (!actorMembership) {
      return { kind: "error", error: "organization_not_found" };
    }
    if (!canChangeMemberRole(actorMembership.role)) {
      return { kind: "error", error: "forbidden" };
    }

    const targetMembership = await findMembershipRole(
      transaction,
      organizationId,
      userId,
    );
    if (!targetMembership) {
      return { kind: "error", error: "member_not_found" };
    }
    if (targetMembership.role === "OWNER") {
      return { kind: "error", error: "owner_role_protected" };
    }

    const updated = await updateMembershipRole(
      transaction,
      organizationId,
      userId,
      targetMembership.role,
      role,
    );

    if (updated.count !== 1) {
      return { kind: "error", error: "membership_changed_retry" };
    }
    await recordAuditLog(transaction, {
      actorUserId,
      organizationId,
      action: "member.role_changed",
      targetType: "user",
      targetId: userId,
      metadata: { from: targetMembership.role, to: role },
    });
    return { kind: "updated" };
  });

export const removeMember = async (
  organizationId: string,
  actorUserId: string,
  userId: string,
): Promise<MembershipRemovalResult> =>
  withMembershipTransaction(async (transaction) => {
    const actorMembership = await findMembershipRole(
      transaction,
      organizationId,
      actorUserId,
    );
    if (!actorMembership) {
      return { kind: "error", error: "organization_not_found" };
    }

    const targetMembership = await findMembershipRole(
      transaction,
      organizationId,
      userId,
    );
    if (!targetMembership) {
      return { kind: "error", error: "member_not_found" };
    }

    const error = getMemberRemovalError(
      actorMembership.role,
      targetMembership.role,
      userId === actorUserId,
    );
    if (error) {
      return { kind: "error", error };
    }

    const deleted = await deleteMembership(
      transaction,
      organizationId,
      userId,
      targetMembership.role,
    );

    if (deleted.count !== 1) {
      return { kind: "error", error: "membership_changed_retry" };
    }
    await recordAuditLog(transaction, {
      actorUserId,
      organizationId,
      action: "member.removed",
      targetType: "user",
      targetId: userId,
      metadata: { role: targetMembership.role },
    });
    return { kind: "removed" };
  });
