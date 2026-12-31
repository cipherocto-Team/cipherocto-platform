import type { FastifyInstance, FastifyRequest } from "fastify";
import rawBody from "fastify-raw-body";
import { Prisma } from "../../../generated/prisma/client.js";
import { z } from "zod";
import {
  getBillingAccountAccess,
  replyForAccessError,
} from "../../subscriptions/index.js";
import { getUserId } from "../../../common/auth/session.js";
import { prisma } from "../../../infrastructure/database/prisma.js";
import {
  RazorpayApiError,
  type RazorpayGateway,
} from "../../../infrastructure/payments/razorpay.js";

const checkoutParamsSchema = z.object({
  billingAccountId: z.string().uuid(),
  subscriptionId: z.string().uuid(),
});
const emptyBodySchema = z.object({}).strict();

const webhookEnvelopeSchema = z.object({
  event: z.string().min(1).max(100),
});
const capturedWebhookSchema = z.object({
  payload: z.object({
    payment: z.object({
      entity: z.object({
        id: z.string().min(1).max(64),
        order_id: z.string().min(1).max(64),
        amount: z.number().int().positive(),
        currency: z.string().regex(/^[A-Z]{3}$/),
        status: z.literal("captured"),
        captured: z.literal(true),
      }),
    }),
  }),
});

const isUniqueConstraintError = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

const getSingleHeader = (
  request: FastifyRequest,
  name: string,
): string | undefined => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

const periodEnd = (
  start: Date,
  interval: "MONTHLY" | "YEARLY",
): Date => {
  const year = start.getUTCFullYear() + (interval === "YEARLY" ? 1 : 0);
  const month = start.getUTCMonth() + (interval === "MONTHLY" ? 1 : 0);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  return new Date(
    Date.UTC(
      year,
      month,
      Math.min(start.getUTCDate(), lastDay),
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds(),
      start.getUTCMilliseconds(),
    ),
  );
};

const registerRoutes = (
  app: FastifyInstance,
  gateway: RazorpayGateway,
): void => {
  app.post(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions/:subscriptionId/checkout",
    async (request, reply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const parsedParams = checkoutParamsSchema.safeParse(request.params);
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
      if (!gateway.keyId) {
        return reply.code(503).send({ error: "payment_provider_unavailable" });
      }

      try {
        const result = await prisma.$transaction(async (transaction) => {
          await transaction.$queryRaw`
            SELECT "id"
            FROM "subscriptions"
            WHERE "id" = ${parsedParams.data.subscriptionId}::uuid
              AND "billingAccountId" = ${access.billingAccountId}::uuid
            FOR UPDATE
          `;

          const subscription = await transaction.subscription.findFirst({
            where: {
              id: parsedParams.data.subscriptionId,
              billingAccountId: access.billingAccountId,
            },
            select: {
              id: true,
              amountMinor: true,
              currencyCode: true,
              status: true,
            },
          });
          if (!subscription) {
            return { kind: "not_found" as const };
          }
          if (subscription.status !== "PENDING") {
            return { kind: "not_pending" as const };
          }
          if (subscription.amountMinor <= 0) {
            return { kind: "unsupported_free_plan" as const };
          }

          const existing = await transaction.paymentTransaction.findUnique({
            where: { subscriptionId: subscription.id },
          });
          if (existing) {
            return { kind: "existing" as const, payment: existing };
          }

          const receipt = `sub_${subscription.id.replaceAll("-", "")}`;
          const order = await gateway.createOrder({
            amount: subscription.amountMinor,
            currency: subscription.currencyCode,
            receipt,
            subscriptionId: subscription.id,
          });
          const payment = await transaction.paymentTransaction.create({
            data: {
              subscriptionId: subscription.id,
              provider: "RAZORPAY",
              receipt,
              providerOrderId: order.id,
              amountMinor: order.amount,
              currencyCode: order.currency,
            },
          });
          return { kind: "created" as const, payment };
        }, { maxWait: 5_000, timeout: 15_000 });

        if (result.kind === "not_found") {
          return reply.code(404).send({ error: "subscription_not_found" });
        }
        if (result.kind === "not_pending") {
          return reply.code(409).send({ error: "subscription_not_pending" });
        }
        if (result.kind === "unsupported_free_plan") {
          return reply.code(409).send({ error: "free_plan_not_supported" });
        }

        return reply
          .code(result.kind === "created" ? 201 : 200)
          .send({
            checkout: {
              keyId: gateway.keyId,
              orderId: result.payment.providerOrderId,
              amount: result.payment.amountMinor,
              currency: result.payment.currencyCode,
              receipt: result.payment.receipt,
            },
          });
      } catch (error) {
        if (error instanceof RazorpayApiError) {
          request.log.error({ err: error }, "Razorpay order creation failed");
          return reply.code(502).send({ error: "payment_provider_error" });
        }
        throw error;
      }
    },
  );

  app.post(
    "/api/v1/payments/razorpay/webhook",
    { config: { rawBody: true } },
    async (request, reply) => {
      if (!gateway.webhookConfigured) {
        return reply.code(503).send({ error: "payment_provider_unavailable" });
      }
      const rawBodyValue = request.rawBody;
      const signature = getSingleHeader(request, "x-razorpay-signature");
      const providerEventId = getSingleHeader(
        request,
        "x-razorpay-event-id",
      );
      if (
        !Buffer.isBuffer(rawBodyValue) ||
        !signature ||
        !providerEventId ||
        providerEventId.length > 128
      ) {
        return reply.code(400).send({ error: "invalid_webhook" });
      }
      if (!gateway.verifyWebhookSignature(rawBodyValue, signature)) {
        return reply.code(400).send({ error: "invalid_webhook_signature" });
      }

      const envelope = webhookEnvelopeSchema.safeParse(request.body);
      if (!envelope.success) {
        return reply.code(400).send({ error: "invalid_webhook" });
      }
      const payment =
        envelope.data.event === "payment.captured"
          ? capturedWebhookSchema.safeParse(request.body)
          : null;
      if (payment && !payment.success) {
        return reply.code(400).send({ error: "invalid_webhook" });
      }

      try {
        const result = await prisma.$transaction(async (transaction) => {
          const previousEvent =
            await transaction.paymentWebhookEvent.findUnique({
              where: {
                provider_providerEventId: {
                  provider: "RAZORPAY",
                  providerEventId,
                },
              },
              select: { id: true },
            });
          if (previousEvent) {
            return "duplicate" as const;
          }

          const capturedPayment = payment?.success
            ? payment.data.payload.payment.entity
            : null;
          const paymentTransaction = capturedPayment
            ? await transaction.paymentTransaction.findUnique({
                where: { providerOrderId: capturedPayment.order_id },
                select: {
                  id: true,
                  subscriptionId: true,
                  amountMinor: true,
                  currencyCode: true,
                  status: true,
                },
              })
            : null;

          await transaction.paymentWebhookEvent.create({
            data: {
              provider: "RAZORPAY",
              providerEventId,
              eventType: envelope.data.event,
              ...(paymentTransaction
                ? { paymentTransactionId: paymentTransaction.id }
                : {}),
            },
          });

          if (!capturedPayment || !paymentTransaction) {
            return "unmatched" as const;
          }
          if (
            paymentTransaction.amountMinor !== capturedPayment.amount ||
            paymentTransaction.currencyCode !== capturedPayment.currency
          ) {
            return "mismatch" as const;
          }

          await transaction.$queryRaw`
            SELECT "id"
            FROM "subscriptions"
            WHERE "id" = ${paymentTransaction.subscriptionId}::uuid
            FOR UPDATE
          `;
          const subscription = await transaction.subscription.findUnique({
            where: { id: paymentTransaction.subscriptionId },
            select: {
              status: true,
              billingInterval: true,
              planId: true,
            },
          });
          if (
            !subscription ||
            subscription.status !== "PENDING" ||
            paymentTransaction.status !== "CREATED"
          ) {
            return "not_activatable" as const;
          }

          const startsAt = new Date();
          const endsAt = periodEnd(startsAt, subscription.billingInterval);
          const planFeatures = await transaction.planFeature.findMany({
            where: { planId: subscription.planId },
            select: { featureId: true, limitValue: true },
          });
          if (planFeatures.length > 0) {
            await transaction.entitlement.createMany({
              data: planFeatures.map(({ featureId, limitValue }) => ({
                subscriptionId: paymentTransaction.subscriptionId,
                featureId,
                limitValue,
                startsAt,
                expiresAt: endsAt,
              })),
            });
          }
          await transaction.paymentTransaction.update({
            where: { id: paymentTransaction.id },
            data: {
              providerPaymentId: capturedPayment.id,
              status: "CAPTURED",
              capturedAt: startsAt,
            },
          });
          await transaction.subscription.update({
            where: { id: paymentTransaction.subscriptionId },
            data: {
              status: "ACTIVE",
              currentPeriodStartsAt: startsAt,
              currentPeriodEndsAt: endsAt,
            },
          });
          return "captured" as const;
        });

        if (result === "unmatched" || result === "mismatch") {
          request.log.warn(
            { providerEventId, eventType: envelope.data.event, result },
            "Razorpay webhook was recorded without activating a subscription",
          );
        } else if (result === "not_activatable") {
          request.log.error(
            { providerEventId },
            "Captured Razorpay payment could not activate its subscription",
          );
        }
        return { received: true, duplicate: result === "duplicate" };
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          const existingEvent =
            await prisma.paymentWebhookEvent.findUnique({
              where: {
                provider_providerEventId: {
                  provider: "RAZORPAY",
                  providerEventId,
                },
              },
              select: { id: true },
            });
          if (existingEvent) {
            return { received: true, duplicate: true };
          }
        }
        throw error;
      }
    },
  );
};

export const registerPaymentRoutes = async (
  app: FastifyInstance,
  gateway: RazorpayGateway,
): Promise<void> => {
  await app.register(rawBody, {
    global: false,
    encoding: false,
  });
  registerRoutes(app, gateway);
};
