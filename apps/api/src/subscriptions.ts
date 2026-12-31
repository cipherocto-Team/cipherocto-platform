import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { auth } from "./auth.js";
import { prisma } from "./lib/prisma.js";

const billingAccountParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
});

const subscriptionParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
  subscriptionId: z.string().uuid(),
});

const listSubscriptionsQuerySchema = z
  .object({
    cursor: z.string().uuid().optional(),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

const createSubscriptionSchema = z
  .object({
    planId: z.string().uuid(),
  })
  .strict();

const emptyBodySchema = z.object({}).strict();
const idempotencyKeySchema = z
  .string()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/);

const subscriptionSelect = {
  id: true,
  planId: true,
  status: true,
  amountMinor: true,
  currencyCode: true,
  billingInterval: true,
  currentPeriodStartsAt: true,
  currentPeriodEndsAt: true,
  canceledAt: true,
  createdAt: true,
  updatedAt: true,
  plan: {
    select: {
      key: true,
      name: true,
      product: { select: { key: true, name: true } },
    },
  },
} as const;

type BillingAccountAccess =
  | { billingAccountId: string }
  | { statusCode: 403 | 404; error: string };

type BillingAccountAction = "read" | "manage";

const getUserId = async (request: FastifyRequest): Promise<string | null> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });
  return session?.user.id ?? null;
};

const getBillingAccountAccess = async (
  userId: string,
  billingAccountId: string,
  action: BillingAccountAction,
): Promise<BillingAccountAccess> => {
  const billingAccount = await prisma.billingAccount.findUnique({
    where: { id: billingAccountId },
    select: {
      id: true,
      type: true,
      userId: true,
      organizationId: true,
    },
  });
  if (!billingAccount) {
    return { statusCode: 404, error: "billing_account_not_found" };
  }

  if (billingAccount.type === "PERSONAL") {
    return billingAccount.userId === userId
      ? { billingAccountId: billingAccount.id }
      : { statusCode: 404, error: "billing_account_not_found" };
  }

  if (!billingAccount.organizationId) {
    throw new Error("Organization billing account is missing its organization");
  }

  const membership = await prisma.organizationMembership.findUnique({
    where: {
      organizationId_userId: {
        organizationId: billingAccount.organizationId,
        userId,
      },
    },
    select: { role: true },
  });
  if (!membership) {
    return { statusCode: 404, error: "billing_account_not_found" };
  }

  if (
    membership.role === "MEMBER" ||
    (action === "manage" && membership.role !== "OWNER")
  ) {
    return { statusCode: 403, error: "forbidden" };
  }

  return { billingAccountId: billingAccount.id };
};

const replyForAccessError = (
  reply: FastifyReply,
  access: Extract<BillingAccountAccess, { statusCode: 403 | 404 }>,
) => reply.code(access.statusCode).send({ error: access.error });

const isUniqueConstraintError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

const findByIdempotencyKey = (
  billingAccountId: string,
  idempotencyKey: string,
) =>
  prisma.subscription.findUnique({
    where: {
      billingAccountId_idempotencyKey: {
        billingAccountId,
        idempotencyKey,
      },
    },
    select: subscriptionSelect,
  });

export const registerSubscriptionRoutes = (app: FastifyInstance): void => {
  app.get(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions",
    async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = billingAccountParamsSchema.safeParse(request.params);
      const parsedQuery = listSubscriptionsQuerySchema.safeParse(request.query);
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

      const { cursor, pageSize } = parsedQuery.data;
      const subscriptions = await prisma.subscription.findMany({
        where: {
          billingAccountId: access.billingAccountId,
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: subscriptionSelect,
        orderBy: { id: "asc" },
        take: pageSize + 1,
      });
      const hasMore = subscriptions.length > pageSize;
      const pageSubscriptions = subscriptions.slice(0, pageSize);

      return {
        subscriptions: pageSubscriptions,
        pagination: {
          pageSize,
          nextCursor: hasMore
            ? pageSubscriptions[pageSubscriptions.length - 1]?.id
            : null,
        },
      };
    },
  );

  app.post(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions",
    async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = billingAccountParamsSchema.safeParse(request.params);
      const parsedBody = createSubscriptionSchema.safeParse(request.body);
      const parsedIdempotencyKey = idempotencyKeySchema.safeParse(
        request.headers["idempotency-key"],
      );
      if (
        !parsedParams.success ||
        !parsedBody.success ||
        !parsedIdempotencyKey.success
      ) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: [
            ...(parsedParams.success ? [] : parsedParams.error.issues),
            ...(parsedBody.success ? [] : parsedBody.error.issues),
            ...(parsedIdempotencyKey.success
              ? []
              : parsedIdempotencyKey.error.issues),
          ],
        });
      }

      const access = await getBillingAccountAccess(
        userId,
        parsedParams.data.billingAccountId,
        "manage",
      );
      if (!("billingAccountId" in access)) {
        return replyForAccessError(reply, access);
      }

      const { planId } = parsedBody.data;
      const idempotencyKey = parsedIdempotencyKey.data;
      const existing = await findByIdempotencyKey(
        access.billingAccountId,
        idempotencyKey,
      );
      if (existing) {
        if (existing.planId !== planId) {
          return reply.code(409).send({ error: "idempotency_key_reused" });
        }
        return reply.code(200).send({ subscription: existing });
      }

      const plan = await prisma.plan.findUnique({
        where: { id: planId },
        select: {
          id: true,
          amountMinor: true,
          currencyCode: true,
          billingInterval: true,
          status: true,
          product: { select: { status: true } },
        },
      });
      if (
        !plan ||
        plan.status !== "ACTIVE" ||
        plan.product.status !== "ACTIVE"
      ) {
        return reply.code(404).send({ error: "plan_not_found" });
      }

      try {
        const subscription = await prisma.subscription.create({
          data: {
            billingAccountId: access.billingAccountId,
            planId: plan.id,
            requestedByUserId: userId,
            idempotencyKey,
            amountMinor: plan.amountMinor,
            currencyCode: plan.currencyCode,
            billingInterval: plan.billingInterval,
          },
          select: subscriptionSelect,
        });
        return reply.code(201).send({ subscription });
      } catch (error) {
        if (!isUniqueConstraintError(error)) {
          throw error;
        }

        const racedRequest = await findByIdempotencyKey(
          access.billingAccountId,
          idempotencyKey,
        );
        if (!racedRequest) {
          throw error;
        }
        if (racedRequest.planId !== planId) {
          return reply.code(409).send({ error: "idempotency_key_reused" });
        }
        return reply.code(200).send({ subscription: racedRequest });
      }
    },
  );

  app.post(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions/:subscriptionId/cancel",
    async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = subscriptionParamsSchema.safeParse(request.params);
      if (!parsedParams.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedParams.error.issues,
        });
      }

      const parsedBody = emptyBodySchema.safeParse(request.body ?? {});
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "invalid_request",
          issues: parsedBody.error.issues,
        });
      }

      const access = await getBillingAccountAccess(
        userId,
        parsedParams.data.billingAccountId,
        "manage",
      );
      if (!("billingAccountId" in access)) {
        return replyForAccessError(reply, access);
      }

      const subscriptionWhere = {
        id: parsedParams.data.subscriptionId,
        billingAccountId: access.billingAccountId,
      };
      const current = await prisma.subscription.findFirst({
        where: subscriptionWhere,
        select: { id: true, status: true },
      });
      if (!current) {
        return reply.code(404).send({ error: "subscription_not_found" });
      }
      if (current.status === "CANCELED") {
        const subscription = await prisma.subscription.findUniqueOrThrow({
          where: { id: current.id },
          select: subscriptionSelect,
        });
        return { subscription };
      }
      if (current.status !== "PENDING") {
        return reply.code(409).send({ error: "subscription_not_pending" });
      }

      const canceled = await prisma.subscription.updateMany({
        where: { ...subscriptionWhere, status: "PENDING" },
        data: { status: "CANCELED", canceledAt: new Date() },
      });
      if (canceled.count === 0) {
        const latest = await prisma.subscription.findFirst({
          where: subscriptionWhere,
          select: { id: true, status: true },
        });
        if (latest?.status === "CANCELED") {
          const subscription = await prisma.subscription.findUniqueOrThrow({
            where: { id: latest.id },
            select: subscriptionSelect,
          });
          return { subscription };
        }
        return reply.code(409).send({ error: "subscription_not_pending" });
      }

      const subscription = await prisma.subscription.findUniqueOrThrow({
        where: { id: current.id },
        select: subscriptionSelect,
      });
      return { subscription };
    },
  );
};
