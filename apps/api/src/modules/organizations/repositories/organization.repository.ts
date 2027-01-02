import { prisma } from "../../../infrastructure/database/prisma.js";
import type { Prisma } from "../../../generated/prisma/client.js";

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

export const createOrganizationWithOwner = async (
  transaction: Prisma.TransactionClient,
  name: string,
  userId: string,
) => {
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
};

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
    select: {
      ...organizationMembershipSelect,
      organization: {
        select: {
          ...organizationSummarySelect,
          billingAccount: { select: { id: true } },
        },
      },
    },
  });

export const updateOrganizationName = (
  transaction: Prisma.TransactionClient,
  organizationId: string,
  name: string,
) =>
  transaction.organization.update({
    where: { id: organizationId },
    data: { name },
    select: organizationSummarySelect,
  });
