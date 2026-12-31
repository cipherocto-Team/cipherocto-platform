import { randomBytes } from "node:crypto";
import { sendOrganizationInvitationEmail } from "../../../infrastructure/email/mailer.js";
import {
  acceptInvitationTransaction,
  createOrRefreshPendingInvitation,
  findActiveInvitationForManagement,
  findInvitationByTokenHash,
  findOrganizationInvitationActor,
  hasOrganizationMembership,
  isExistingOrganizationMember,
  listActiveOrganizationInvitations,
  revokeActiveInvitation,
  rotateInvitationToken,
} from "../repositories/invitation.repository.js";
import {
  canCreateInvitation,
  canManageInvitationRole,
  hashInvitationToken,
} from "../policies/invitation.policy.js";
import type { CreateInvitationInput } from "../schemas/invitation.schema.js";
import { isUniqueConstraintError } from "../../../common/errors/unique-constraint.js";

const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;

export const createOrganizationInvitation = async (
  organizationId: string,
  userId: string,
  input: CreateInvitationInput,
) => {
  const actor = await findOrganizationInvitationActor(organizationId, userId);
  if (!actor) {
    return { kind: "error" as const, error: "organization_not_found" as const };
  }
  if (!canCreateInvitation(actor.role, input.role)) {
    return { kind: "error" as const, error: "forbidden" as const };
  }
  if (await isExistingOrganizationMember(organizationId, input.email)) {
    return { kind: "error" as const, error: "already_a_member" as const };
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + invitationLifetimeMs);
  try {
    const invitation = await createOrRefreshPendingInvitation(
      organizationId,
      userId,
      input,
      hashInvitationToken(token),
      expiresAt,
    );
    try {
      await sendOrganizationInvitationEmail(
        input.email,
        actor.organization.name,
        invitation.role,
        token,
      );
    } catch (error: unknown) {
      return {
        kind: "email_error" as const,
        error,
        invitationId: invitation.id,
      };
    }
    return { kind: "created" as const, invitation };
  } catch (error: unknown) {
    if (isUniqueConstraintError(error)) {
      return { kind: "error" as const, error: "invitation_already_pending" as const };
    }
    throw error;
  }
};

export const listOrganizationInvitations = async (
  organizationId: string,
  userId: string,
  cursor: string | undefined,
  pageSize: number,
) => {
  const actor = await findOrganizationInvitationActor(organizationId, userId);
  if (!actor) {
    return { kind: "error" as const, error: "organization_not_found" as const };
  }
  if (actor.role === "MEMBER") {
    return { kind: "error" as const, error: "forbidden" as const };
  }

  const invitations = await listActiveOrganizationInvitations(
    organizationId,
    actor.role,
    cursor,
    pageSize,
  );
  const hasMore = invitations.length > pageSize;
  const page = invitations.slice(0, pageSize);
  const now = new Date();
  return {
    kind: "listed" as const,
    invitations: page.map((invitation) => ({
      ...invitation,
      status: invitation.expiresAt <= now ? "EXPIRED" : "PENDING",
    })),
    pagination: {
      pageSize,
      nextCursor: hasMore ? page[page.length - 1]?.id : null,
    },
  };
};

export const resendOrganizationInvitation = async (
  organizationId: string,
  invitationId: string,
  userId: string,
) => {
  const actor = await findOrganizationInvitationActor(organizationId, userId);
  if (!actor) {
    return { kind: "error" as const, error: "organization_not_found" as const };
  }
  if (actor.role === "MEMBER") {
    return { kind: "error" as const, error: "forbidden" as const };
  }

  const invitation = await findActiveInvitationForManagement(
    organizationId,
    invitationId,
  );
  if (!invitation) {
    return { kind: "error" as const, error: "invitation_not_found" as const };
  }
  if (!canManageInvitationRole(actor.role, invitation.role)) {
    return { kind: "error" as const, error: "forbidden" as const };
  }
  if (await isExistingOrganizationMember(organizationId, invitation.email)) {
    return { kind: "error" as const, error: "already_a_member" as const };
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + invitationLifetimeMs);
  const updated = await rotateInvitationToken(
    organizationId,
    invitationId,
    userId,
    hashInvitationToken(token),
    expiresAt,
  );
  if (updated.count !== 1) {
    return { kind: "error" as const, error: "invitation_not_found" as const };
  }
  try {
    await sendOrganizationInvitationEmail(
      invitation.email,
      invitation.organization.name,
      invitation.role,
      token,
    );
  } catch (error: unknown) {
    return { kind: "email_error" as const, error, invitationId };
  }
  return {
    kind: "resent" as const,
    invitation: {
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt,
    },
  };
};

export const revokeOrganizationInvitation = async (
  organizationId: string,
  invitationId: string,
  userId: string,
) => {
  const actor = await findOrganizationInvitationActor(organizationId, userId);
  if (!actor) {
    return { kind: "error" as const, error: "organization_not_found" as const };
  }
  if (actor.role === "MEMBER") {
    return { kind: "error" as const, error: "forbidden" as const };
  }

  const invitation = await findActiveInvitationForManagement(
    organizationId,
    invitationId,
  );
  if (!invitation) {
    return { kind: "error" as const, error: "invitation_not_found" as const };
  }
  if (!canManageInvitationRole(actor.role, invitation.role)) {
    return { kind: "error" as const, error: "forbidden" as const };
  }
  if (!(await revokeActiveInvitation(organizationId, invitationId))) {
    return { kind: "error" as const, error: "invitation_not_found" as const };
  }
  return { kind: "revoked" as const };
};

export const acceptOrganizationInvitation = async (
  token: string,
  userId: string,
  email: string,
) => {
  const invitation = await findInvitationByTokenHash(hashInvitationToken(token));
  if (
    !invitation ||
    invitation.acceptedAt ||
    invitation.revokedAt ||
    invitation.expiresAt <= new Date() ||
    invitation.email !== email.toLowerCase()
  ) {
    return { kind: "error" as const, error: "invitation_not_found" as const };
  }
  if (
    await hasOrganizationMembership(invitation.organizationId, userId)
  ) {
    return { kind: "error" as const, error: "already_a_member" as const };
  }

  const accepted = await acceptInvitationTransaction(
    invitation.id,
    invitation.organizationId,
    userId,
    invitation.role,
    new Date(),
  );
  if (!accepted) {
    return { kind: "error" as const, error: "invitation_not_found" as const };
  }
  return {
    kind: "accepted" as const,
    organizationId: invitation.organizationId,
    role: invitation.role,
  };
};
