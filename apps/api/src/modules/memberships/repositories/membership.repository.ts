import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../../infrastructure/database/prisma.js";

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
