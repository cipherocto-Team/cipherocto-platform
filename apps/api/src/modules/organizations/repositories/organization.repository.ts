import { prisma } from "../../../infrastructure/database/prisma.js";

const organizationSummarySelect = {
  id: true,
  name: true,
  createdAt: true,
  updatedAt: true,
} as const;

const organizationMembershipSelect = {
  userId: true,
  role: true,
  organization: { select: organizationSummarySelect },
} as const;

export const createOrganizationWithOwner = (name: string, userId: string) =>
  prisma.$transaction(async (transaction) => {
    const organization = await transaction.organization.create({
      data: { name },
    });

    await transaction.organizationMembership.create({
      data: {
        organizationId: organization.id,
        userId,
        role: "OWNER",
      },
    });

    return organization;
  });

export const listOrganizationMembershipsForUser = (userId: string) =>
  prisma.organizationMembership.findMany({
    where: { userId },
    select: organizationMembershipSelect,
    orderBy: { createdAt: "asc" },
  });

export const findOrganizationMembershipForUser = (
  organizationId: string,
  userId: string,
) =>
  prisma.organizationMembership.findUnique({
    where: {
      organizationId_userId: {
        organizationId,
        userId,
      },
    },
    select: organizationMembershipSelect,
  });
