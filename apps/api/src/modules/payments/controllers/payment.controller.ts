import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import {
  getBillingAccountAccess,
  replyForAccessError,
} from "../../billing-accounts/index.js";
import type { RazorpayGateway } from "../../../infrastructure/payments/razorpay.js";
import {
  capturedWebhookSchema,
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
import type { CapturedPayment } from "../types/payment.types.js";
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

  return {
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
