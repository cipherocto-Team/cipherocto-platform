import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { auth } from "./auth.js";
import { prisma } from "./lib/prisma.js";

const productKeySchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const productParamsSchema = z.object({
  productKey: productKeySchema,
});

const productIdParamsSchema = z.object({
  productId: z.string().uuid(),
});

const applicationParamsSchema = z.object({
  productId: z.string().uuid(),
  applicationId: z.string().uuid(),
});

const catalogQuerySchema = z
  .object({
    cursor: productKeySchema.optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const createProductSchema = z
  .object({
    key: productKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

const updateProductSchema = z
  .object({
    key: productKeySchema.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(["DRAFT", "ACTIVE", "RETIRED"]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const createApplicationSchema = z
  .object({
    key: productKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

const updateApplicationSchema = z
  .object({
    key: productKeySchema.optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(["DRAFT", "ACTIVE", "RETIRED"]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const publicProductSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  applications: {
    where: { status: "ACTIVE" as const },
    select: {
      id: true,
      key: true,
      name: true,
      description: true,
    },
    orderBy: { key: "asc" as const },
  },
} as const;

const adminProductSelect = {
  id: true,
  key: true,
  name: true,
  description: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  applications: {
    select: {
      id: true,
      key: true,
      name: true,
      description: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { key: "asc" as const },
  },
} as const;

const requirePlatformAdmin = async (
  request: FastifyRequest,
  reply: FastifyReply,
  platformAdminEmails: ReadonlySet<string>,
): Promise<boolean> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });

  if (!session) {
    reply.code(401).send({ error: "unauthorized" });
    return false;
  }

  if (
    !session.user.emailVerified ||
    !platformAdminEmails.has(session.user.email.toLowerCase())
  ) {
    reply.code(403).send({ error: "forbidden" });
    return false;
  }

  return true;
};

const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

export const registerProductRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
): void => {
  app.get("/api/v1/products", async (request, reply) => {
    const parsedQuery = catalogQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedQuery.error.issues,
      });
    }

    const { cursor, pageSize } = parsedQuery.data;
    const products = await prisma.product.findMany({
      where: {
        status: "ACTIVE",
        ...(cursor ? { key: { gt: cursor } } : {}),
      },
      select: publicProductSelect,
      orderBy: { key: "asc" },
      take: pageSize + 1,
    });
    const hasMore = products.length > pageSize;
    const pageProducts = products.slice(0, pageSize);

    return {
      products: pageProducts,
      pagination: {
        pageSize,
        nextCursor: hasMore
          ? pageProducts[pageProducts.length - 1]?.key
          : null,
      },
    };
  });

  app.get("/api/v1/products/:productKey", async (request, reply) => {
    const parsedParams = productParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedParams.error.issues,
      });
    }

    const product = await prisma.product.findFirst({
      where: {
        key: parsedParams.data.productKey,
        status: "ACTIVE",
      },
      select: publicProductSelect,
    });
    if (!product) {
      return reply.code(404).send({ error: "product_not_found" });
    }

    return { product };
  });

  app.get("/api/v1/admin/products", async (request, reply) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }

    const parsedQuery = catalogQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedQuery.error.issues,
      });
    }

    const { cursor, pageSize } = parsedQuery.data;
    const products = await prisma.product.findMany({
      where: cursor ? { key: { gt: cursor } } : {},
      select: adminProductSelect,
      orderBy: { key: "asc" },
      take: pageSize + 1,
    });
    const hasMore = products.length > pageSize;
    const pageProducts = products.slice(0, pageSize);

    return {
      products: pageProducts,
      pagination: {
        pageSize,
        nextCursor: hasMore
          ? pageProducts[pageProducts.length - 1]?.key
          : null,
      },
    };
  });

  app.post("/api/v1/admin/products", async (request, reply) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }

    const parsedBody = createProductSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedBody.error.issues,
      });
    }

    try {
      const product = await prisma.product.create({
        data: {
          ...parsedBody.data,
          description: parsedBody.data.description ?? null,
        },
        select: adminProductSelect,
      });
      return reply.code(201).send({ product });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
      return reply.code(409).send({ error: "product_key_already_exists" });
    }
  });

  app.patch("/api/v1/admin/products/:productId", async (request, reply) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }

    const parsedParams = productIdParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedParams.error.issues,
      });
    }
    const parsedBody = updateProductSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({
        error: "invalid_request",
        issues: parsedBody.error.issues,
      });
    }

    try {
      const updated = await prisma.product.updateMany({
        where: { id: parsedParams.data.productId },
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
          ...(parsedBody.data.status !== undefined
            ? { status: parsedBody.data.status }
            : {}),
        },
      });
      if (updated.count !== 1) {
        return reply.code(404).send({ error: "product_not_found" });
      }

      const product = await prisma.product.findUniqueOrThrow({
        where: { id: parsedParams.data.productId },
        select: adminProductSelect,
      });
      return { product };
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
      return reply.code(409).send({ error: "product_key_already_exists" });
    }
  });

  app.post(
    "/api/v1/admin/products/:productId/applications",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = productIdParamsSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }
      const parsedBody = createApplicationSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedBody.error.issues,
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
        const application = await prisma.application.create({
          data: {
            ...parsedBody.data,
            description: parsedBody.data.description ?? null,
            productId: product.id,
          },
        });
        return reply.code(201).send({ application });
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }
        return reply
          .code(409)
          .send({ error: "application_key_already_exists" });
      }
    },
  );

  app.patch(
    "/api/v1/admin/products/:productId/applications/:applicationId",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = applicationParamsSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }
      const parsedBody = updateApplicationSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedBody.error.issues,
        });
      }

      const application = await prisma.application.findFirst({
        where: {
          id: parsedParams.data.applicationId,
          productId: parsedParams.data.productId,
        },
        select: { id: true },
      });
      if (!application) {
        return reply.code(404).send({ error: "application_not_found" });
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
        await prisma.application.update({
          where: { id: application.id },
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
            ...(parsedBody.data.status !== undefined
              ? { status: parsedBody.data.status }
              : {}),
          },
        });
        const updatedApplication = await prisma.application.findUniqueOrThrow({
          where: { id: application.id },
        });
        return { application: updatedApplication };
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }
        return reply
          .code(409)
          .send({ error: "application_key_already_exists" });
      }
    },
  );
};
