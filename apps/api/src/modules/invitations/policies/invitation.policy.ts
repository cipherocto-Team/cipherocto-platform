import { createHash } from "node:crypto";
import type { InvitationRole } from "../types/invitation.types.js";

export const hashInvitationToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

export const canCreateInvitation = (
  actorRole: InvitationRole,
  invitationRole: "ADMIN" | "MEMBER",
): boolean =>
  actorRole !== "MEMBER" &&
  (invitationRole !== "ADMIN" || actorRole === "OWNER");

export const canManageInvitationRole = (
  actorRole: InvitationRole,
  invitationRole: InvitationRole,
): boolean =>
  actorRole === "OWNER" ||
  (actorRole === "ADMIN" && invitationRole === "MEMBER");
