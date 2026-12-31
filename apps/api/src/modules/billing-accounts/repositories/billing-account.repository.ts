import { prisma } from "../../../infrastructure/database/prisma.js";
import type { BillingAccountSummary } from "../types/billing-account.types.js";

const billingAccountSelect = {
  id: true,
  type: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const findBillingAccount = (billingAccountId: string) =>
  prisma.billingAccount.findUnique({
    where: { id: billingAccountId },
    select: { id: true, type: true, userId: true, organizationId: true },
  });

export const findPersonalBillingAccount = (
  userId: string,
): Promise<BillingAccountSummary | null> =>
  prisma.billingAccount.findUnique({
    where: { userId },
    select: billingAccountSelect,
  });

export const upsertPersonalBillingAccount = (
  userId: string,
): Promise<BillingAccountSummary> =>
  prisma.billingAccount.upsert({
    where: { userId },
    create: { type: "PERSONAL", userId },
    update: {},
    select: billingAccountSelect,
  });

export const findOrganizationMembershipRole = (
  organizationId: string,
  userId: string,
) =>
  prisma.organizationMembership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true },
  });

export const findOrganizationBillingAccount = (
  organizationId: string,
): Promise<BillingAccountSummary | null> =>
  prisma.billingAccount.findUnique({
    where: { organizationId },
    select: billingAccountSelect,
  });

export const upsertOrganizationBillingAccount = (
  organizationId: string,
): Promise<BillingAccountSummary> =>
  prisma.billingAccount.upsert({
    where: { organizationId },
    create: { type: "ORGANIZATION", organizationId },
    update: {},
    select: billingAccountSelect,
  });
