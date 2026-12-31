import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { auth } from "./auth.js";
import { prisma } from "./infrastructure/database/prisma.js";
import { requirePlatformAdmin } from "./common/middleware/platform-admin.js";

const productKeySchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const productIdParamsSchema = z.object({
  productId: z.string().uuid(),
});

const planParamsSchema = z.object({
  productId: z.string().uuid(),
  planId: z.string().uuid(),
});

const organizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});

const planListQuerySchema = z
  .object({
    cursor: productKeySchema.optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const emptyBodySchema = z.object({}).strict();
const amountMinorSchema = z.number().int().min(0).max(2_147_483_647);

const createPlanSchema = z
  .object({
    key: productKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
    amountMinor: amountMinorSchema,
    currencyCode: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
    billingInterval: z.enum(["MONTHLY", "YEARLY"]),
  })
  .strict();

const updatePlanSchema = z
  .object({
    key: productKeySchema.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    amountMinor: amountMinorSchema.optional(),
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    billingInterval: z.enum(["MONTHLY", "YEARLY"]).optional(),
    status: z.enum(["DRAFT", "ACTIVE", "RETIRED"]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const publicPlanSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  amountMinor: true,
  currencyCode: true,
  billingInterval: true,
} as const;

const adminPlanSelect = {
  id: true,
  productId: true,
  key: true,
  name: true,
  description: true,
  amountMinor: true,
  currencyCode: true,
  billingInterval: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

const billingAccountSelect = {
  id: true,
  type: true,
  createdAt: true,
  updatedAt: true,
} as const;

const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

const getUserId = async (request: FastifyRequest): Promise<string | null> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });
  return session?.user.id ?? null;
};

export const registerBillingRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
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

  app.get("/api/v1/products/:productKey/plans", async (request, reply) => {
    const parsedParams = z
      .object({ productKey: productKeySchema })
      .safeParse(request.params);
    const parsedQuery = planListQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: [
          ...(parsedParams.success ? [] : parsedParams.error.issues),
          ...(parsedQuery.success ? [] : parsedQuery.error.issues),
        ],
      });
    }

    const product = await prisma.product.findFirst({
      where: { key: parsedParams.data.productKey, status: "ACTIVE" },
      select: { id: true },
    });
    if (!product) {
      return reply.code(404).send({ error: "product_not_found" });
    }

    const { cursor, pageSize } = parsedQuery.data;
    const plans = await prisma.plan.findMany({
      where: {
        productId: product.id,
        status: "ACTIVE",
        ...(cursor ? { key: { gt: cursor } } : {}),
      },
      select: publicPlanSelect,
      orderBy: { key: "asc" },
      take: pageSize + 1,
    });
    const hasMore = plans.length > pageSize;
    const pagePlans = plans.slice(0, pageSize);

    return {
      plans: pagePlans,
      pagination: {
        pageSize,
        nextCursor: hasMore ? pagePlans[pagePlans.length - 1]?.key : null,
      },
    };
  });

  app.get(
    "/api/v1/admin/products/:productId/plans",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = productIdParamsSchema.safeParse(request.params);
      const parsedQuery = planListQuerySchema.safeParse(request.query);
      if (!parsedParams.success || !parsedQuery.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedQuery.success ? [] : parsedQuery.error.issues),
          ],
        });
      }

      const product = await prisma.product.findUnique({
        where: { id: parsedParams.data.productId },
        select: { id: true },
      });
      if (!product) {
        return reply.code(404).send({ error: "product_not_found" });
      }

      const { cursor, pageSize } = parsedQuery.data;
      const plans = await prisma.plan.findMany({
        where: {
          productId: product.id,
          ...(cursor ? { key: { gt: cursor } } : {}),
        },
        select: adminPlanSelect,
        orderBy: { key: "asc" },
        take: pageSize + 1,
      });
      const hasMore = plans.length > pageSize;
      const pagePlans = plans.slice(0, pageSize);

      return {
        plans: pagePlans,
        pagination: {
          pageSize,
          nextCursor: hasMore ? pagePlans[pagePlans.length - 1]?.key : null,
        },
      };
    },
  );

  app.post(
    "/api/v1/admin/products/:productId/plans",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = productIdParamsSchema.safeParse(request.params);
      const parsedBody = createPlanSchema.safeParse(request.body);
      if (!parsedParams.success || !parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedBody.success ? [] : parsedBody.error.issues),
          ],
        });
      }

      const product = await prisma.product.findUnique({
        where: { id: parsedParams.data.productId },
        select: { id: true },
      });
      if (!product) {
        return reply.code(404).send({ error: "product_not_found" });
      }

      try {
        const plan = await prisma.plan.create({
          data: {
            ...parsedBody.data,
            description: parsedBody.data.description ?? null,
            productId: product.id,
          },
          select: adminPlanSelect,
        });
        return reply.code(201).send({ plan });
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }
        return reply.code(409).send({ error: "plan_key_already_exists" });
      }
    },
  );

  app.patch(
    "/api/v1/admin/products/:productId/plans/:planId",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = planParamsSchema.safeParse(request.params);
      const parsedBody = updatePlanSchema.safeParse(request.body);
      if (!parsedParams.success || !parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedBody.success ? [] : parsedBody.error.issues),
          ],
        });
      }

      const plan = await prisma.plan.findFirst({
        where: {
          id: parsedParams.data.planId,
          productId: parsedParams.data.productId,
        },
        select: { id: true, status: true },
      });
      if (!plan) {
        return reply.code(404).send({ error: "plan_not_found" });
      }

      if (plan.status !== "DRAFT" && parsedBody.data.status === "DRAFT") {
        return reply.code(409).send({ error: "plan_cannot_return_to_draft" });
      }

      const changesPricing =
        parsedBody.data.amountMinor !== undefined ||
        parsedBody.data.currencyCode !== undefined ||
        parsedBody.data.billingInterval !== undefined;
      if (plan.status !== "DRAFT" && changesPricing) {
        return reply.code(409).send({ error: "plan_pricing_locked" });
      }

      if (parsedBody.data.status === "ACTIVE") {
        const product = await prisma.product.findUnique({
          where: { id: parsedParams.data.productId },
          select: { status: true },
        });
        if (product?.status !== "ACTIVE") {
          return reply.code(409).send({ error: "product_not_active" });
        }
      }

      try {
        const updatedPlan = await prisma.plan.update({
          where: { id: plan.id },
          data: {
            ...(parsedBody.data.key !== undefined
              ? { key: parsedBody.data.key }
              : {}),
            ...(parsedBody.data.name !== undefined
              ? { name: parsedBody.data.name }
              : {}),
            ...(parsedBody.data.description !== undefined
              ? { description: parsedBody.data.description }
              : {}),
            ...(parsedBody.data.amountMinor !== undefined
              ? { amountMinor: parsedBody.data.amountMinor }
              : {}),
            ...(parsedBody.data.currencyCode !== undefined
              ? { currencyCode: parsedBody.data.currencyCode }
              : {}),
            ...(parsedBody.data.billingInterval !== undefined
              ? { billingInterval: parsedBody.data.billingInterval }
              : {}),
            ...(parsedBody.data.status !== undefined
              ? { status: parsedBody.data.status }
              : {}),
          },
          select: adminPlanSelect,
        });
        return { plan: updatedPlan };
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }
        return reply.code(409).send({ error: "plan_key_already_exists" });
      }
    },
  );
};
