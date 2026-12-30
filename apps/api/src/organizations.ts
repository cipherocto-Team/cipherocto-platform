import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { auth } from "./auth.js";
import { prisma } from "./lib/prisma.js";

const createOrganizationSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
  })
  .strict();

const organizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});

const getUserId = async (request: FastifyRequest): Promise<string | null> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });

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
};
