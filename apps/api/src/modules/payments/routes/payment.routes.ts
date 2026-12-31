import type { FastifyInstance } from "fastify";
import rawBody from "fastify-raw-body";
import type { RazorpayGateway } from "../../../infrastructure/payments/razorpay.js";
import { createPaymentControllers } from "../controllers/payment.controller.js";

export const registerPaymentRoutes = async (
  app: FastifyInstance,
  gateway: RazorpayGateway,
): Promise<void> => {
  await app.register(rawBody, {
    global: false,
    encoding: false,
  });
  const controllers = createPaymentControllers(gateway);

  app.post(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions/:subscriptionId/checkout",
    controllers.checkout,
  );
  app.post(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions/:subscriptionId/renew",
    controllers.renew,
  );
  app.post(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions/:subscriptionId/autopay",
    controllers.enableAutopay,
  );
  app.delete(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions/:subscriptionId/autopay",
    controllers.disableAutopay,
  );
  app.get(
    "/api/v1/billing-accounts/:billingAccountId/payments",
    controllers.listPayments,
  );
  app.post(
    "/api/v1/payments/razorpay/webhook",
    { config: { rawBody: true } },
    controllers.webhook,
  );
};
