import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import type { MembershipRole } from "../types/membership.types.js";

export const findActorMembership = (organizationId: string, userId: string) =>
  prisma.organizationMembership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { id: true },
  });

export const findOrganizationMembers = (
  organizationId: string,
  cursor: string | undefined,
  pageSize: number,
) =>
  prisma.organizationMembership.findMany({
    where: {
      organizationId,
      ...(cursor ? { userId: { gt: cursor } } : {}),
    },
    select: {
      role: true,
      createdAt: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: { userId: "asc" },
    take: pageSize + 1,
  });

export const withMembershipTransaction = <T>(
  callback: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> => prisma.$transaction(callback);

export const findMembershipRole = (
  transaction: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
) =>
  transaction.organizationMembership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true },
  });

// The current role is part of the filter so a concurrent change matches nothing.
export const updateMembershipRole = (
  transaction: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  currentRole: MembershipRole,
  role: MembershipRole,
) =>
  transaction.organizationMembership.updateMany({
    where: { organizationId, userId, role: currentRole },
    data: { role },
  });

export const deleteMembership = (
  transaction: Prisma.TransactionClient,
  organizationId: string,
  userId: string,
  currentRole: MembershipRole,
) =>
  transaction.organizationMembership.deleteMany({
    where: { organizationId, userId, role: currentRole },
  });
