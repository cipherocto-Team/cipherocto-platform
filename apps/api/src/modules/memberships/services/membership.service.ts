import {
  findActorMembership,
  findOrganizationMembers,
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
  const hasMore = memberships.length > pageSize;
  const pageMemberships = memberships.slice(0, pageSize);
  return {
    kind: "listed" as const,
    members: pageMemberships.map(({ role, createdAt, user }) => ({
      userId: user.id,
      name: user.name,
      email: user.email,
      role,
      joinedAt: createdAt,
    })),
    pagination: {
      pageSize,
      nextCursor: hasMore
        ? pageMemberships[pageMemberships.length - 1]?.user.id
        : null,
    },
  };
};

export const changeMemberRole = async (
  organizationId: string,
  actorUserId: string,
  userId: string,
  role: "ADMIN" | "MEMBER",
): Promise<MembershipRoleChangeResult> =>
  withMembershipTransaction(async (transaction) => {
    const actorMembership =
      await transaction.organizationMembership.findUnique({
        where: {
          organizationId_userId: { organizationId, userId: actorUserId },
        },
        select: { role: true },
      });
    if (!actorMembership) {
      return { kind: "error", error: "organization_not_found" };
    }
    if (!canChangeMemberRole(actorMembership.role)) {
      return { kind: "error", error: "forbidden" };
    }

    const targetMembership =
      await transaction.organizationMembership.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        select: { role: true },
      });
    if (!targetMembership) {
      return { kind: "error", error: "member_not_found" };
    }
    if (targetMembership.role === "OWNER") {
      return { kind: "error", error: "owner_role_protected" };
    }

    const updated = await transaction.organizationMembership.updateMany({
      where: {
        organizationId,
        userId,
        role: targetMembership.role,
      },
      data: { role },
    });

    return updated.count === 1
      ? { kind: "updated" }
      : { kind: "error", error: "membership_changed_retry" };
  });

export const removeMember = async (
  organizationId: string,
  actorUserId: string,
  userId: string,
): Promise<MembershipRemovalResult> =>
  withMembershipTransaction(async (transaction) => {
    const actorMembership =
      await transaction.organizationMembership.findUnique({
        where: {
          organizationId_userId: { organizationId, userId: actorUserId },
        },
        select: { role: true },
      });
    if (!actorMembership) {
      return { kind: "error", error: "organization_not_found" };
    }

    const targetMembership =
      await transaction.organizationMembership.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        select: { role: true },
      });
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

    const deleted = await transaction.organizationMembership.deleteMany({
      where: {
        organizationId,
        userId,
        role: targetMembership.role,
      },
    });

    return deleted.count === 1
      ? { kind: "removed" }
      : { kind: "error", error: "membership_changed_retry" };
  });
