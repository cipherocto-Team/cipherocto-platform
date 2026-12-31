import { createHash, randomBytes } from "node:crypto";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { auth } from "./auth.js";
import { sendOrganizationInvitationEmail } from "./lib/mailer.js";
import { prisma } from "./lib/prisma.js";

const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;

const createOrganizationSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
  })
  .strict();

const organizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});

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

const getAuthenticatedUser = async (request: FastifyRequest) =>
  auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });

const hashInvitationToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

const getUserId = async (request: FastifyRequest): Promise<string | null> => {
  const session = await getAuthenticatedUser(request);
  return session?.user.id ?? null;
};

const parseOrganizationId = (request: FastifyRequest) =>
  organizationParamsSchema.safeParse(request.params);

export const registerOrganizationRoutes = (app: FastifyInstance): void => {
  app.post("/api/v1/organizations", async (request, reply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const parsedBody = createOrganizationSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedBody.error.issues,
      });
    }

    const organization = await prisma.$transaction(async (transaction) => {
      const createdOrganization = await transaction.organization.create({
        data: { name: parsedBody.data.name },
      });

      await transaction.organizationMembership.create({
        data: {
          organizationId: createdOrganization.id,
          userId,
          role: "OWNER",
        },
      });

      return createdOrganization;
    });

    return reply.code(201).send({ organization, role: "OWNER" });
  });

  app.get("/api/v1/organizations", async (request, reply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const memberships = await prisma.organizationMembership.findMany({
      where: { userId },
      select: {
        role: true,
        organization: {
          select: {
            id: true,
            name: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return {
      organizations: memberships.map(({ organization, role }) => ({
        ...organization,
        role,
      })),
    };
  });

  app.get("/api/v1/organizations/:organizationId", async (request, reply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const parsedParams = parseOrganizationId(request);
    if (!parsedParams.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedParams.error.issues,
      });
    }

    const membership = await prisma.organizationMembership.findUnique({
      where: {
        organizationId_userId: {
          organizationId: parsedParams.data.organizationId,
          userId,
        },
      },
      select: {
        role: true,
        organization: {
          select: {
            id: true,
            name: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!membership) {
      return reply.code(404).send({ error: "organization_not_found" });
    }

    return { organization: membership.organization, role: membership.role };
  });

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
