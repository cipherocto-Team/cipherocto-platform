import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { auth } from "../auth/auth.js";
import { prisma } from "../../infrastructure/database/prisma.js";

const organizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});
const emptyBodySchema = z.object({}).strict();
const billingAccountSelect = {
  id: true,
  type: true,
  createdAt: true,
  updatedAt: true,
} as const;

const getUserId = async (request: FastifyRequest): Promise<string | null> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });
  return session?.user.id ?? null;
};

export const registerBillingAccountRoutes = (
  app: FastifyInstance,
): void => {
  app.get("/api/v1/users/me/billing-account", async (request, reply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const billingAccount = await prisma.billingAccount.findUnique({
      where: { userId },
      select: billingAccountSelect,
    });
    return { billingAccount };
  });

  app.put("/api/v1/users/me/billing-account", async (request, reply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const parsedBody = emptyBodySchema.safeParse(request.body ?? {});
    if (!parsedBody.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedBody.error.issues,
      });
    }

    const billingAccount = await prisma.billingAccount.upsert({
      where: { userId },
      create: { type: "PERSONAL", userId },
      update: {},
      select: billingAccountSelect,
    });
    return { billingAccount };
  });

  app.get(
    "/api/v1/organizations/:organizationId/billing-account",
    async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = organizationParamsSchema.safeParse(request.params);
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
        select: { role: true },
      });
      if (!membership) {
        return reply.code(404).send({ error: "organization_not_found" });
      }
      if (membership.role === "MEMBER") {
        return reply.code(403).send({ error: "forbidden" });
      }

      const billingAccount = await prisma.billingAccount.findUnique({
        where: { organizationId: parsedParams.data.organizationId },
        select: billingAccountSelect,
      });
      return { billingAccount };
    },
  );

  app.put(
    "/api/v1/organizations/:organizationId/billing-account",
    async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = organizationParamsSchema.safeParse(request.params);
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
        select: { role: true },
      });
      if (!membership) {
        return reply.code(404).send({ error: "organization_not_found" });
      }
      if (membership.role !== "OWNER") {
        return reply.code(403).send({ error: "forbidden" });
      }

      const parsedBody = emptyBodySchema.safeParse(request.body ?? {});
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedBody.error.issues,
        });
      }

      const billingAccount = await prisma.billingAccount.upsert({
        where: { organizationId: parsedParams.data.organizationId },
        create: {
          type: "ORGANIZATION",
          organizationId: parsedParams.data.organizationId,
        },
        update: {},
        select: billingAccountSelect,
      });
      return { billingAccount };
    },
  );
};
