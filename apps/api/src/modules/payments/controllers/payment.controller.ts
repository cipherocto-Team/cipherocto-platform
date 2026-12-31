import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import {
  getBillingAccountAccess,
  replyForAccessError,
} from "../../billing-accounts/index.js";
import type { RazorpayGateway } from "../../../infrastructure/payments/razorpay.js";
import {
  capturedWebhookSchema,
  chargedWebhookSchema,
  recurringEventTypes,
  recurringWebhookSchema,
  billingAccountParamsSchema,
  checkoutParamsSchema,
  paymentListQuerySchema,
  emptyBodySchema,
  webhookEnvelopeSchema,
} from "../schemas/payment.schema.js";
import {
  createPaymentOrder,
  listBillingAccountPayments,
  processCapturedWebhook,
} from "../services/payment.service.js";
import type {
  CapturedPayment,
  RecurringEvent,
} from "../types/payment.types.js";
import {
  disableAutopay,
  enableAutopay,
} from "../services/autopay.service.js";
import { processRecurringWebhook } from "../services/recurring-webhook.service.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";

const getSingleHeader = (
  request: FastifyRequest,
  name: string,
): string | undefined => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

export const createPaymentControllers = (gateway: RazorpayGateway) => {
  const orderHandler = (purpose: "initial" | "renewal") => async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const parsedParams = checkoutParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const parsedBody = emptyBodySchema.safeParse(request.body ?? {});
    if (!parsedBody.success) {
      return invalidRequest(reply, parsedBody.error.issues);
    }
    const access = await getBillingAccountAccess(
      userId,
      parsedParams.data.billingAccountId,
      "manage",
    );
    if (!("billingAccountId" in access)) {
      return replyForAccessError(reply, access);
    }

    const result = await createPaymentOrder(
      purpose,
      request,
      userId,
      access,
      parsedParams.data.subscriptionId,
      gateway,
    );
    if (result.kind === "provider_unavailable") {
      return reply.code(503).send({ error: "payment_provider_unavailable" });
    }
    if (result.kind === "provider_error") {
      return reply.code(502).send({ error: "payment_provider_error" });
    }
    if (result.kind === "not_found") {
      return reply.code(404).send({ error: "subscription_not_found" });
    }
    if (result.kind === "not_pending") {
      return reply.code(409).send({ error: "subscription_not_pending" });
    }
    if (
      result.kind === "not_renewable" ||
      result.kind === "plan_not_available" ||
      result.kind === "autopay_enabled" ||
      result.kind === "already_renewed"
    ) {
      const error =
        result.kind === "not_renewable"
          ? "subscription_not_renewable"
          : result.kind;
      return reply.code(409).send({ error });
    }
    if (result.kind === "unsupported_free_plan") {
      return reply.code(409).send({ error: "free_plan_not_supported" });
    }
    return reply.code(result.kind === "created" ? 201 : 200).send({
      checkout: {
        keyId: gateway.keyId,
        orderId: result.payment.providerOrderId,
        amount: result.payment.amountMinor,
        currency: result.payment.currencyCode,
        receipt: result.payment.receipt,
      },
    });
  };

  const autopayHandler = (
    operation: typeof enableAutopay | typeof disableAutopay,
  ) => async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const parsedParams = checkoutParamsSchema.safeParse(request.params);
    if (!parsedParams.success) {
      return invalidRequest(reply, parsedParams.error.issues);
    }
    const parsedBody = emptyBodySchema.safeParse(request.body ?? {});
    if (!parsedBody.success) {
      return invalidRequest(reply, parsedBody.error.issues);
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

    const result = await operation(
      request,
      userId,
      access,
      parsedParams.data.subscriptionId,
      gateway,
    );
    switch (result.kind) {
      case "provider_error":
        return reply.code(502).send({ error: "payment_provider_error" });
      case "not_found":
        return reply.code(404).send({ error: "subscription_not_found" });
      case "not_enabled":
        return reply.code(404).send({ error: "autopay_not_enabled" });
      case "not_renewable":
        return reply.code(409).send({ error: "subscription_not_renewable" });
      case "plan_not_available":
        return reply.code(409).send({ error: "plan_not_available" });
      case "disabled":
        return reply.code(204).send();
      default:
        return reply.code(result.kind === "created" ? 201 : 200).send({
          autopay: {
            keyId: gateway.keyId,
            providerSubscriptionId: result.mandate.providerSubscriptionId,
            status: result.mandate.status,
          },
        });
    }
  };

  return {
    enableAutopay: autopayHandler(enableAutopay),
    disableAutopay: autopayHandler(disableAutopay),
    checkout: orderHandler("initial"),
    renew: orderHandler("renewal"),

    listPayments: async (request: FastifyRequest, reply: FastifyReply) => {
      const userId = await getUserId(request);
      if (!userId) {
        return reply.code(401).send({ error: "unauthorized" });
      }
      const parsedParams = billingAccountParamsSchema.safeParse(request.params);
      const parsedQuery = paymentListQuerySchema.safeParse(request.query);
      if (!parsedParams.success || !parsedQuery.success) {
        return invalidRequest(reply, [
          ...(parsedParams.success ? [] : parsedParams.error.issues),
          ...(parsedQuery.success ? [] : parsedQuery.error.issues),
        ]);
      }
      const access = await getBillingAccountAccess(
        userId,
        parsedParams.data.billingAccountId,
        "read",
      );
      if (!("billingAccountId" in access)) {
        return replyForAccessError(reply, access);
      }
      return listBillingAccountPayments(access.billingAccountId, parsedQuery.data);
    },

    webhook: async (request: FastifyRequest, reply: FastifyReply) => {
      if (!gateway.webhookConfigured) {
        return reply.code(503).send({ error: "payment_provider_unavailable" });
      }
      const rawBodyValue = request.rawBody;
      const signature = getSingleHeader(request, "x-razorpay-signature");
      const providerEventId = getSingleHeader(request, "x-razorpay-event-id");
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
      const eventType = envelope.data.event;
      if (Object.hasOwn(recurringEventTypes, eventType)) {
        const type =
          recurringEventTypes[eventType as keyof typeof recurringEventTypes];
        let recurringEvent: RecurringEvent;
        if (type === "charged") {
          const charged = chargedWebhookSchema.safeParse(request.body);
          if (!charged.success) {
            return reply.code(400).send({ error: "invalid_webhook" });
          }
          recurringEvent = {
            type,
            providerSubscriptionId:
              charged.data.payload.subscription.entity.id,
            payment: charged.data.payload.payment.entity,
          };
        } else {
          const parsed = recurringWebhookSchema.safeParse(request.body);
          if (!parsed.success) {
            return reply.code(400).send({ error: "invalid_webhook" });
          }
          recurringEvent = {
            type,
            providerSubscriptionId: parsed.data.payload.subscription.entity.id,
          };
        }
        const outcome = await processRecurringWebhook(
          providerEventId,
          eventType,
          recurringEvent,
        );
        if (outcome === "unmatched" || outcome === "mismatch") {
          request.log.warn(
            { providerEventId, eventType, result: outcome },
            "Razorpay autopay webhook was recorded without any change",
          );
        } else if (outcome === "not_activatable") {
          request.log.error(
            { providerEventId },
            "Autopay charged a canceled subscription",
          );
        }
        return { received: true, duplicate: outcome === "duplicate" };
      }

      const payment =
        envelope.data.event === "payment.captured"
          ? capturedWebhookSchema.safeParse(request.body)
          : null;
      if (payment && !payment.success) {
        return reply.code(400).send({ error: "invalid_webhook" });
      }

      const capturedPayment: CapturedPayment | null =
        payment?.success
          ? payment.data.payload.payment.entity
          : null;
      const processed = await processCapturedWebhook(
        providerEventId,
        envelope.data.event,
        capturedPayment,
      );
      if (
        processed.result === "unmatched" ||
        processed.result === "mismatch"
      ) {
        request.log.warn(
          { providerEventId, eventType: envelope.data.event, result: processed.result },
          "Razorpay webhook was recorded without activating a subscription",
        );
      } else if (processed.result === "not_activatable") {
        request.log.error(
          { providerEventId },
          "Captured Razorpay payment could not activate its subscription",
        );
      }
      return {
        received: true,
        duplicate: processed.result === "duplicate",
      };
    },
  };
};
