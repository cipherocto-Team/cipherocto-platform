import type { FastifyInstance } from "fastify";
import { createSubscriptionControllers } from "../controllers/subscription.controller.js";

export const registerSubscriptionRoutes = (app: FastifyInstance): void => {
  const controllers = createSubscriptionControllers();

  app.get(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions",
    controllers.listSubscriptions,
  );
  app.post(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions",
    controllers.createSubscription,
  );
  app.post(
    "/api/v1/billing-accounts/:billingAccountId/subscriptions/:subscriptionId/cancel",
    controllers.cancelSubscription,
  );
};
