import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getBillingAccountAccess, getUserId, replyForAccessError } from "./subscriptions.js";
import { prisma } from "./lib/prisma.js";
import { requirePlatformAdmin } from "./lib/platform-admin.js";

const featureKeySchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const productParamsSchema = z.object({ productId: z.string().uuid() });
const planFeatureParamsSchema = z.object({
  productId: z.string().uuid(),
  planId: z.string().uuid(),
  featureId: z.string().uuid(),
});
const billingAccountParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
});
const listQuerySchema = z
  .object({
    cursor: featureKeySchema.optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
const listEntitlementsQuerySchema = z
  .object({
    productKey: featureKeySchema,
    cursor: featureKeySchema.optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
const createFeatureSchema = z
  .object({
    key: featureKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
    type: z.enum(["BOOLEAN", "LIMIT"]),
  })
  .strict();
const planFeatureSchema = z
  .object({
    limitValue: z.number().int().min(0).max(2_147_483_647).nullable(),
  })
  .strict();

const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

export const registerEntitlementRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
): void => {
  app.get(
    "/api/v1/admin/products/:productId/features",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = productParamsSchema.safeParse(request.params);
      const parsedQuery = listQuerySchema.safeParse(request.query);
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

      const features = await prisma.feature.findMany({
        where: {
          productId: product.id,
          ...(parsedQuery.data.cursor
            ? { key: { gt: parsedQuery.data.cursor } }
            : {}),
        },
        select: {
          id: true,
          key: true,
          name: true,
          description: true,
          type: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { key: "asc" },
        take: parsedQuery.data.pageSize + 1,
      });
      const hasMore = features.length > parsedQuery.data.pageSize;
      const pageFeatures = features.slice(0, parsedQuery.data.pageSize);
      return {
        features: pageFeatures,
        pagination: {
          pageSize: parsedQuery.data.pageSize,
          nextCursor: hasMore
            ? pageFeatures[pageFeatures.length - 1]?.key
            : null,
        },
      };
    },
  );

  app.post(
    "/api/v1/admin/products/:productId/features",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = productParamsSchema.safeParse(request.params);
      const parsedBody = createFeatureSchema.safeParse(request.body);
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
        select: { id: true, status: true },
      });
      if (!product) {
        return reply.code(404).send({ error: "product_not_found" });
      }
      if (product.status === "RETIRED") {
        return reply.code(409).send({ error: "product_retired" });
      }

      try {
        const feature = await prisma.feature.create({
          data: {
            ...parsedBody.data,
            description: parsedBody.data.description ?? null,
            productId: product.id,
          },
        });
        return reply.code(201).send({ feature });
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }
        return reply.code(409).send({ error: "feature_key_already_exists" });
      }
    },
  );

  app.get(
    "/api/v1/admin/products/:productId/plans/:planId/features",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = z
        .object({
          productId: z.string().uuid(),
          planId: z.string().uuid(),
        })
        .safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }
      const plan = await prisma.plan.findFirst({
        where: {
          id: parsedParams.data.planId,
          productId: parsedParams.data.productId,
        },
        select: { id: true },
      });
      if (!plan) {
        return reply.code(404).send({ error: "plan_not_found" });
      }

      const features = await prisma.planFeature.findMany({
        where: { planId: plan.id },
        select: {
          limitValue: true,
          feature: { select: { id: true, key: true, name: true, type: true } },
        },
        orderBy: { feature: { key: "asc" } },
      });
      return { features };
    },
  );

  app.put(
    "/api/v1/admin/products/:productId/plans/:planId/features/:featureId",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = planFeatureParamsSchema.safeParse(request.params);
      const parsedBody = planFeatureSchema.safeParse(request.body);
      if (!parsedParams.success || !parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedBody.success ? [] : parsedBody.error.issues),
          ],
        });
      }

      const [plan, feature] = await Promise.all([
        prisma.plan.findFirst({
          where: {
            id: parsedParams.data.planId,
            productId: parsedParams.data.productId,
          },
          select: { id: true, status: true },
        }),
        prisma.feature.findFirst({
          where: {
            id: parsedParams.data.featureId,
            productId: parsedParams.data.productId,
          },
          select: { id: true, type: true },
        }),
      ]);
      if (!plan) {
        return reply.code(404).send({ error: "plan_not_found" });
      }
      if (!feature) {
        return reply.code(404).send({ error: "feature_not_found" });
      }
      if (plan.status === "RETIRED") {
        return reply.code(409).send({ error: "plan_retired" });
      }
      if (feature.type === "BOOLEAN" && parsedBody.data.limitValue !== null) {
        return reply.code(400).send({ error: "boolean_feature_cannot_have_limit" });
      }

      const mapping = await prisma.planFeature.upsert({
        where: {
          planId_featureId: {
            planId: plan.id,
            featureId: feature.id,
          },
        },
        create: {
          planId: plan.id,
          featureId: feature.id,
          limitValue: parsedBody.data.limitValue,
        },
        update: { limitValue: parsedBody.data.limitValue },
        select: {
          limitValue: true,
          feature: { select: { id: true, key: true, name: true, type: true } },
        },
      });
      return { feature: mapping.feature, limitValue: mapping.limitValue };
    },
  );

  app.delete(
    "/api/v1/admin/products/:productId/plans/:planId/features/:featureId",
    async (request, reply) => {
      if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
        return;
      }

      const parsedParams = planFeatureParamsSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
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
      if (plan.status === "RETIRED") {
        return reply.code(409).send({ error: "plan_retired" });
      }

      const deleted = await prisma.planFeature.deleteMany({
        where: {
          planId: plan.id,
          featureId: parsedParams.data.featureId,
        },
      });
      if (deleted.count !== 1) {
        return reply.code(404).send({ error: "plan_feature_not_found" });
      }
      return reply.code(204).send();
    },
  );

  app.get(
    "/api/v1/billing-accounts/:billingAccountId/entitlements",
    async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = billingAccountParamsSchema.safeParse(request.params);
      const parsedQuery = listEntitlementsQuerySchema.safeParse(request.query);
      if (!parsedParams.success || !parsedQuery.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedQuery.success ? [] : parsedQuery.error.issues),
          ],
        });
      }

      const access = await getBillingAccountAccess(
        userId,
        parsedParams.data.billingAccountId,
        "read",
      );
      if (!("billingAccountId" in access)) {
        return replyForAccessError(reply, access);
      }

      const product = await prisma.product.findUnique({
        where: { key: parsedQuery.data.productKey },
        select: { id: true, key: true },
      });
      if (!product) {
        return reply.code(404).send({ error: "product_not_found" });
      }

      const now = new Date();
      const featuresQuery = await prisma.feature.findMany({
        where: {
          productId: product.id,
          ...(parsedQuery.data.cursor
            ? { key: { gt: parsedQuery.data.cursor } }
            : {}),
        },
        select: { id: true, key: true, name: true, type: true },
        orderBy: { key: "asc" },
        take: parsedQuery.data.pageSize + 1,
      });
      const hasMore = featuresQuery.length > parsedQuery.data.pageSize;
      const features = featuresQuery.slice(0, parsedQuery.data.pageSize);
      const grants = features.length
        ? await prisma.entitlement.findMany({
            where: {
              featureId: { in: features.map(({ id }) => id) },
              startsAt: { lte: now },
              expiresAt: { gt: now },
              subscription: {
                billingAccountId: access.billingAccountId,
                status: "ACTIVE",
                currentPeriodStartsAt: { lte: now },
                currentPeriodEndsAt: { gt: now },
              },
            },
            select: { featureId: true, limitValue: true, expiresAt: true },
          })
        : [];

      const grantsByFeature = new Map<string, typeof grants>();
      for (const grant of grants) {
        const featureGrants = grantsByFeature.get(grant.featureId) ?? [];
        featureGrants.push(grant);
        grantsByFeature.set(grant.featureId, featureGrants);
      }

      return {
        productKey: product.key,
        entitlements: features.map((feature) => {
          const featureGrants = grantsByFeature.get(feature.id) ?? [];
          const hasUnlimitedGrant =
            feature.type === "LIMIT" &&
            featureGrants.some(({ limitValue }) => limitValue === null);
          const maxLimit = featureGrants.reduce<number | null>(
            (currentMax, grant) =>
              grant.limitValue === null
                ? currentMax
                : Math.max(currentMax ?? 0, grant.limitValue),
            null,
          );
          const relevantGrants =
            feature.type === "BOOLEAN"
              ? featureGrants
              : hasUnlimitedGrant
                ? featureGrants.filter(({ limitValue }) => limitValue === null)
                : featureGrants.filter(
                    ({ limitValue }) => limitValue === maxLimit,
                  );
          const expiresAt = relevantGrants.reduce<Date | null>(
            (latest, grant) =>
              latest === null || grant.expiresAt > latest
                ? grant.expiresAt
                : latest,
            null,
          );

          return {
            key: feature.key,
            name: feature.name,
            type: feature.type,
            enabled: featureGrants.length > 0,
            limit:
              feature.type === "BOOLEAN"
                ? null
                : hasUnlimitedGrant
                  ? null
                  : maxLimit,
            expiresAt,
          };
        }),
        pagination: {
          pageSize: parsedQuery.data.pageSize,
          nextCursor: hasMore
            ? features[features.length - 1]?.key
            : null,
        },
      };
    },
  );
};
