import { prisma } from "../../../infrastructure/database/prisma.js";
import type { CreateInvitationInput } from "../schemas/invitation.schema.js";
import type { InvitationRole } from "../types/invitation.types.js";
import type { Prisma } from "../../../generated/prisma/client.js";

export const findOrganizationInvitationActor = (
  organizationId: string,
  userId: string,
) =>
  prisma.organizationMembership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: {
      role: true,
      organization: { select: { name: true } },
    },
  });

export const isExistingOrganizationMember = async (
  organizationId: string,
  email: string,
): Promise<boolean> => {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (!user) {
    return false;
  }
  const membership = await prisma.organizationMembership.findUnique({
    where: { organizationId_userId: { organizationId, userId: user.id } },
    select: { id: true },
  });
  return membership !== null;
};

export const createOrRefreshPendingInvitation = async (
  transaction: Prisma.TransactionClient,
  organizationId: string,
  invitedByUserId: string,
  input: CreateInvitationInput,
  tokenHash: string,
  expiresAt: Date,
) => {
  const pendingInvitation =
    await transaction.organizationInvitation.findFirst({
      where: {
        organizationId,
        email: input.email,
        acceptedAt: null,
        revokedAt: null,
      },
      orderBy: { createdAt: "desc" },
    });

  if (pendingInvitation) {
    return transaction.organizationInvitation.update({
      where: { id: pendingInvitation.id },
      data: {
        role: input.role,
        tokenHash,
        invitedByUserId,
        expiresAt,
      },
      select: { id: true, email: true, role: true, expiresAt: true },
    });
  }

  return transaction.organizationInvitation.create({
    data: {
      organizationId,
      email: input.email,
      role: input.role,
      tokenHash,
      invitedByUserId,
      expiresAt,
    },
    select: { id: true, email: true, role: true, expiresAt: true },
  });
};

export const listActiveOrganizationInvitations = (
  organizationId: string,
  actorRole: "OWNER" | "ADMIN",
  cursor: string | undefined,
  pageSize: number,
) =>
  prisma.organizationInvitation.findMany({
    where: {
      organizationId,
      acceptedAt: null,
      revokedAt: null,
      ...(actorRole === "ADMIN" ? { role: "MEMBER" as const } : {}),
      ...(cursor ? { id: { gt: cursor } } : {}),
    },
    select: {
      id: true,
      email: true,
      role: true,
      createdAt: true,
      expiresAt: true,
    },
    orderBy: { id: "asc" },
    take: pageSize + 1,
  });

export const findActiveInvitationForManagement = (
  organizationId: string,
  invitationId: string,
) =>
  prisma.organizationInvitation.findFirst({
    where: {
      id: invitationId,
      organizationId,
      acceptedAt: null,
      revokedAt: null,
    },
    select: {
      id: true,
      email: true,
      role: true,
      organization: { select: { name: true } },
    },
  });

export const rotateInvitationToken = (
  organizationId: string,
  invitationId: string,
  userId: string,
  tokenHash: string,
  expiresAt: Date,
  db: Prisma.TransactionClient = prisma,
) =>
  db.organizationInvitation.updateMany({
    where: {
      id: invitationId,
      organizationId,
      acceptedAt: null,
      revokedAt: null,
    },
    data: { tokenHash, expiresAt, invitedByUserId: userId },
  });

export const revokeActiveInvitation = async (
  organizationId: string,
  invitationId: string,
  db: Prisma.TransactionClient = prisma,
): Promise<boolean> => {
  const revoked = await db.organizationInvitation.updateMany({
    where: {
      id: invitationId,
      organizationId,
      acceptedAt: null,
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
  return revoked.count === 1;
};

export const findInvitationByTokenHash = (tokenHash: string) =>
  prisma.organizationInvitation.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      organizationId: true,
      email: true,
      role: true,
      expiresAt: true,
      acceptedAt: true,
      revokedAt: true,
    },
  });

export const hasOrganizationMembership = (
  organizationId: string,
  userId: string,
) =>
  prisma.organizationMembership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { id: true },
  });

export const acceptInvitationTransaction = async (
  transaction: Prisma.TransactionClient,
  invitationId: string,
  organizationId: string,
  userId: string,
  role: InvitationRole,
  now: Date,
): Promise<boolean> => {
  const claimed = await transaction.organizationInvitation.updateMany({
    where: {
      id: invitationId,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    data: { acceptedAt: now },
  });
  if (claimed.count !== 1) {
    return false;
  }

  await transaction.organizationMembership.create({
    data: { organizationId, userId, role },
  });
  return true;
};
