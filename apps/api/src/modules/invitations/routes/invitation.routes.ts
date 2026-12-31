import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { sendOrganizationInvitationEmail } from "../../../infrastructure/email/mailer.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import { getAuthenticatedUser, parseOrganizationId } from "../../organizations/shared.js";

const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;

const organizationInvitationParamsSchema = z.object({
  organizationId: z.string().uuid(),
  invitationId: z.string().uuid(),
});

const listInvitationsQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const createInvitationSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(320),
    role: z.enum(["ADMIN", "MEMBER"]).default("MEMBER"),
  })
  .strict();

const acceptInvitationSchema = z
  .object({
    token: z.string().min(32).max(128),
  })
  .strict();

const hashInvitationToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

const parseOrganizationInvitationParams = (request: FastifyRequest) =>
  organizationInvitationParamsSchema.safeParse(request.params);

const canManageInvitationRole = (
  actorRole: "OWNER" | "ADMIN" | "MEMBER",
  invitationRole: "OWNER" | "ADMIN" | "MEMBER",
): boolean =>
  actorRole === "OWNER" ||
  (actorRole === "ADMIN" && invitationRole === "MEMBER");

export const registerInvitationRoutes = (app: FastifyInstance): void => {
  app.post(
    "/api/v1/organizations/:organizationId/invitations",
    async (request, reply) => {
      const session = await getAuthenticatedUser(request);
      if (!session) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = parseOrganizationId(request);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }

      const parsedBody = createInvitationSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedBody.error.issues,
        });
      }

      const organizationId = parsedParams.data.organizationId;
      const membership = await prisma.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId,
            userId: session.user.id,
          },
        },
        select: {
          role: true,
          organization: { select: { name: true } },
        },
      });

      if (!membership) {
        return reply.code(404).send({ error: "organization_not_found" });
      }

      if (
        membership.role === "MEMBER" ||
        (parsedBody.data.role === "ADMIN" && membership.role !== "OWNER")
      ) {
        return reply.code(403).send({ error: "forbidden" });
      }

      const targetUser = await prisma.user.findUnique({
        where: { email: parsedBody.data.email },
        select: { id: true },
      });
      if (targetUser) {
        const existingMembership =
          await prisma.organizationMembership.findUnique({
            where: {
              organizationId_userId: {
                organizationId,
                userId: targetUser.id,
              },
            },
            select: { id: true },
          });
        if (existingMembership) {
          return reply.code(409).send({ error: "already_a_member" });
        }
      }

      const token = randomBytes(32).toString("base64url");
      const tokenHash = hashInvitationToken(token);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + invitationLifetimeMs);

      let invitation: Awaited<
        ReturnType<typeof prisma.organizationInvitation.create>
      >;
      try {
        invitation = await prisma.$transaction(async (transaction) => {
          const pendingInvitation =
            await transaction.organizationInvitation.findFirst({
              where: {
                organizationId,
                email: parsedBody.data.email,
                acceptedAt: null,
                revokedAt: null,
              },
              orderBy: { createdAt: "desc" },
            });

          if (pendingInvitation) {
            return transaction.organizationInvitation.update({
              where: { id: pendingInvitation.id },
              data: {
                role: parsedBody.data.role,
                tokenHash,
                invitedByUserId: session.user.id,
                expiresAt,
              },
            });
          }

          return transaction.organizationInvitation.create({
            data: {
              organizationId,
              email: parsedBody.data.email,
              role: parsedBody.data.role,
              tokenHash,
              invitedByUserId: session.user.id,
              expiresAt,
            },
          });
        });
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }
        return reply.code(409).send({ error: "invitation_already_pending" });
      }

      try {
        await sendOrganizationInvitationEmail(
          parsedBody.data.email,
          membership.organization.name,
          invitation.role,
          token,
        );
      } catch (error) {
        request.log.error(
          { err: error, invitationId: invitation.id },
          "Organization invitation email delivery failed",
        );
        return reply
          .code(502)
          .send({ error: "invitation_email_delivery_failed" });
      }

      return reply.code(201).send({
        invitation: {
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          expiresAt: invitation.expiresAt,
        },
      });
    },
  );

  app.get(
    "/api/v1/organizations/:organizationId/invitations",
    async (request, reply) => {
      const session = await getAuthenticatedUser(request);
      if (!session) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = parseOrganizationId(request);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }

      const parsedQuery = listInvitationsQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedQuery.error.issues,
        });
      }

      const organizationId = parsedParams.data.organizationId;
      const membership = await prisma.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId,
            userId: session.user.id,
          },
        },
        select: { role: true },
      });
      if (!membership) {
        return reply.code(404).send({ error: "organization_not_found" });
      }
      if (membership.role === "MEMBER") {
        return reply.code(403).send({ error: "forbidden" });
      }

      const { cursor, pageSize } = parsedQuery.data;
      const invitations = await prisma.organizationInvitation.findMany({
        where: {
          organizationId,
          acceptedAt: null,
          revokedAt: null,
          ...(membership.role === "ADMIN" ? { role: "MEMBER" as const } : {}),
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
      const hasMore = invitations.length > pageSize;
      const pageInvitations = invitations.slice(0, pageSize);
      const now = new Date();

      return {
        invitations: pageInvitations.map((invitation) => ({
          ...invitation,
          status: invitation.expiresAt <= now ? "EXPIRED" : "PENDING",
        })),
        pagination: {
          pageSize,
          nextCursor: hasMore
            ? pageInvitations[pageInvitations.length - 1]?.id
            : null,
        },
      };
    },
  );

  app.post(
    "/api/v1/organizations/:organizationId/invitations/:invitationId/resend",
    async (request, reply) => {
      const session = await getAuthenticatedUser(request);
      if (!session) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = parseOrganizationInvitationParams(request);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }

      const { organizationId, invitationId } = parsedParams.data;
      const membership = await prisma.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId,
            userId: session.user.id,
          },
        },
        select: { role: true },
      });
      if (!membership) {
        return reply.code(404).send({ error: "organization_not_found" });
      }
      if (membership.role === "MEMBER") {
        return reply.code(403).send({ error: "forbidden" });
      }

      const invitation = await prisma.organizationInvitation.findFirst({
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
      if (!invitation) {
        return reply.code(404).send({ error: "invitation_not_found" });
      }
      if (!canManageInvitationRole(membership.role, invitation.role)) {
        return reply.code(403).send({ error: "forbidden" });
      }

      const existingUser = await prisma.user.findUnique({
        where: { email: invitation.email },
        select: { id: true },
      });
      if (existingUser) {
        const existingMembership =
          await prisma.organizationMembership.findUnique({
            where: {
              organizationId_userId: {
                organizationId,
                userId: existingUser.id,
              },
            },
            select: { id: true },
          });
        if (existingMembership) {
          return reply.code(409).send({ error: "already_a_member" });
        }
      }

      const token = randomBytes(32).toString("base64url");
      const expiresAt = new Date(Date.now() + invitationLifetimeMs);
      const updated = await prisma.organizationInvitation.updateMany({
        where: {
          id: invitationId,
          organizationId,
          acceptedAt: null,
          revokedAt: null,
        },
        data: {
          tokenHash: hashInvitationToken(token),
          expiresAt,
          invitedByUserId: session.user.id,
        },
      });
      if (updated.count !== 1) {
        return reply.code(404).send({ error: "invitation_not_found" });
      }

      try {
        await sendOrganizationInvitationEmail(
          invitation.email,
          invitation.organization.name,
          invitation.role,
          token,
        );
      } catch (error) {
        request.log.error(
          { err: error, invitationId },
          "Organization invitation email delivery failed",
        );
        return reply
          .code(502)
          .send({ error: "invitation_email_delivery_failed" });
      }

      return {
        invitation: {
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          expiresAt,
        },
      };
    },
  );

  app.delete(
    "/api/v1/organizations/:organizationId/invitations/:invitationId",
    async (request, reply) => {
      const session = await getAuthenticatedUser(request);
      if (!session) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = parseOrganizationInvitationParams(request);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }

      const { organizationId, invitationId } = parsedParams.data;
      const membership = await prisma.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId,
            userId: session.user.id,
          },
        },
        select: { role: true },
      });
      if (!membership) {
        return reply.code(404).send({ error: "organization_not_found" });
      }
      if (membership.role === "MEMBER") {
        return reply.code(403).send({ error: "forbidden" });
      }

      const invitation = await prisma.organizationInvitation.findFirst({
        where: {
          id: invitationId,
          organizationId,
          acceptedAt: null,
          revokedAt: null,
        },
        select: { role: true },
      });
      if (!invitation) {
        return reply.code(404).send({ error: "invitation_not_found" });
      }
      if (!canManageInvitationRole(membership.role, invitation.role)) {
        return reply.code(403).send({ error: "forbidden" });
      }

      const revoked = await prisma.organizationInvitation.updateMany({
        where: {
          id: invitationId,
          organizationId,
          acceptedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) {
        return reply.code(404).send({ error: "invitation_not_found" });
      }

      return reply.code(204).send();
    },
  );

  app.post(
    "/api/v1/organization-invitations/accept",
    async (request, reply) => {
      const session = await getAuthenticatedUser(request);
      if (!session) {
        return reply.code(401).send({ error: "unauthorized" });
      }
      if (!session.user.emailVerified) {
        return reply.code(403).send({ error: "email_not_verified" });
      }

      const parsedBody = acceptInvitationSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedBody.error.issues,
        });
      }

      const invitation = await prisma.organizationInvitation.findUnique({
        where: { tokenHash: hashInvitationToken(parsedBody.data.token) },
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

      if (
        !invitation ||
        invitation.acceptedAt ||
        invitation.revokedAt ||
        invitation.expiresAt <= new Date() ||
        invitation.email !== session.user.email.toLowerCase()
      ) {
        return reply.code(404).send({ error: "invitation_not_found" });
      }

      const existingMembership =
        await prisma.organizationMembership.findUnique({
          where: {
            organizationId_userId: {
              organizationId: invitation.organizationId,
              userId: session.user.id,
            },
          },
          select: { id: true },
        });
      if (existingMembership) {
        return reply.code(409).send({ error: "already_a_member" });
      }

      const now = new Date();
      const accepted = await prisma.$transaction(async (transaction) => {
        const claimed = await transaction.organizationInvitation.updateMany({
          where: {
            id: invitation.id,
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
          data: {
            organizationId: invitation.organizationId,
            userId: session.user.id,
            role: invitation.role,
          },
        });
        return true;
      });

      if (!accepted) {
        return reply.code(404).send({ error: "invitation_not_found" });
      }

      return reply.code(200).send({
        organizationId: invitation.organizationId,
        role: invitation.role,
      });
    },
  );
};
