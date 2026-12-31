import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../../infrastructure/database/prisma.js";
import { getAuthenticatedUser, parseOrganizationId } from "../organizations/shared.js";

const organizationMemberParamsSchema = z.object({
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
});

const listMembersQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const updateMemberRoleSchema = z
  .object({
    role: z.enum(["ADMIN", "MEMBER"]),
  })
  .strict();

const parseOrganizationMemberParams = (request: FastifyRequest) =>
  organizationMemberParamsSchema.safeParse(request.params);

export const registerMembershipRoutes = (app: FastifyInstance): void => {
  app.get(
    "/api/v1/organizations/:organizationId/members",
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

      const parsedQuery = listMembersQuerySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedQuery.error.issues,
        });
      }

      const organizationId = parsedParams.data.organizationId;
      const actorMembership =
        await prisma.organizationMembership.findUnique({
          where: {
            organizationId_userId: {
              organizationId,
              userId: session.user.id,
            },
          },
          select: { id: true },
        });

      if (!actorMembership) {
        return reply.code(404).send({ error: "organization_not_found" });
      }

      const { cursor, pageSize } = parsedQuery.data;
      const where = {
        organizationId,
        ...(cursor ? { userId: { gt: cursor } } : {}),
      };
      const memberships = await prisma.organizationMembership.findMany({
        where,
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
      const hasMore = memberships.length > pageSize;
      const pageMemberships = memberships.slice(0, pageSize);

      return {
        members: pageMemberships.map(({ role, createdAt, user }) => ({
          userId: user.id,
          name: user.name,
          email: user.email,
          role,
          joinedAt: createdAt,
        })),
        pagination: {
          pageSize,
          nextCursor: hasMore
            ? pageMemberships[pageMemberships.length - 1]?.user.id
            : null,
        },
      };
    },
  );

  app.patch(
    "/api/v1/organizations/:organizationId/members/:userId/role",
    async (request, reply) => {
      const session = await getAuthenticatedUser(request);
      if (!session) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = parseOrganizationMemberParams(request);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }

      const parsedBody = updateMemberRoleSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedBody.error.issues,
        });
      }

      const { organizationId, userId } = parsedParams.data;
      const result = await prisma.$transaction(async (transaction) => {
        const actorMembership =
          await transaction.organizationMembership.findUnique({
            where: {
              organizationId_userId: {
                organizationId,
                userId: session.user.id,
              },
            },
            select: { role: true },
          });
        if (!actorMembership) {
          return { kind: "organization_not_found" as const };
        }
        if (actorMembership.role !== "OWNER") {
          return { kind: "forbidden" as const };
        }

        const targetMembership =
          await transaction.organizationMembership.findUnique({
            where: {
              organizationId_userId: { organizationId, userId },
            },
            select: { role: true },
          });
        if (!targetMembership) {
          return { kind: "membership_not_found" as const };
        }
        if (targetMembership.role === "OWNER") {
          return { kind: "owner_role_protected" as const };
        }

        const updated = await transaction.organizationMembership.updateMany({
          where: {
            organizationId,
            userId,
            role: targetMembership.role,
          },
          data: { role: parsedBody.data.role },
        });

        return updated.count === 1
          ? { kind: "updated" as const }
          : { kind: "membership_changed" as const };
      });

      if (result.kind === "organization_not_found") {
        return reply.code(404).send({ error: "organization_not_found" });
      }
      if (result.kind === "forbidden") {
        return reply.code(403).send({ error: "forbidden" });
      }
      if (result.kind === "membership_not_found") {
        return reply.code(404).send({ error: "member_not_found" });
      }
      if (result.kind === "owner_role_protected") {
        return reply.code(409).send({ error: "owner_role_protected" });
      }
      if (result.kind === "membership_changed") {
        return reply.code(409).send({ error: "membership_changed_retry" });
      }

      return {
        membership: { userId, role: parsedBody.data.role },
      };
    },
  );

  app.delete(
    "/api/v1/organizations/:organizationId/members/:userId",
    async (request, reply) => {
      const session = await getAuthenticatedUser(request);
      if (!session) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = parseOrganizationMemberParams(request);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }

      const { organizationId, userId } = parsedParams.data;
      const result = await prisma.$transaction(async (transaction) => {
        const actorMembership =
          await transaction.organizationMembership.findUnique({
            where: {
              organizationId_userId: {
                organizationId,
                userId: session.user.id,
              },
            },
            select: { role: true },
          });
        if (!actorMembership) {
          return { kind: "organization_not_found" as const };
        }

        const targetMembership =
          await transaction.organizationMembership.findUnique({
            where: {
              organizationId_userId: { organizationId, userId },
            },
            select: { role: true },
          });
        if (!targetMembership) {
          return { kind: "membership_not_found" as const };
        }

        const isLeavingOrganization = userId === session.user.id;
        if (isLeavingOrganization && actorMembership.role === "OWNER") {
          return { kind: "owner_cannot_leave" as const };
        }

        if (
          !isLeavingOrganization &&
          actorMembership.role !== "OWNER" &&
          !(actorMembership.role === "ADMIN" && targetMembership.role === "MEMBER")
        ) {
          return { kind: "forbidden" as const };
        }

        if (targetMembership.role === "OWNER") {
          return { kind: "owner_role_protected" as const };
        }

        const deleted = await transaction.organizationMembership.deleteMany({
          where: {
            organizationId,
            userId,
            role: targetMembership.role,
          },
        });

        return deleted.count === 1
          ? { kind: "removed" as const }
          : { kind: "membership_changed" as const };
      });

      if (result.kind === "organization_not_found") {
        return reply.code(404).send({ error: "organization_not_found" });
      }
      if (result.kind === "membership_not_found") {
        return reply.code(404).send({ error: "member_not_found" });
      }
      if (result.kind === "owner_cannot_leave") {
        return reply.code(409).send({ error: "owner_cannot_leave" });
      }
      if (result.kind === "owner_role_protected") {
        return reply.code(409).send({ error: "owner_role_protected" });
      }
      if (result.kind === "forbidden") {
        return reply.code(403).send({ error: "forbidden" });
      }
      if (result.kind === "membership_changed") {
        return reply.code(409).send({ error: "membership_changed_retry" });
      }

      return reply.code(204).send();
    },
  );


};
