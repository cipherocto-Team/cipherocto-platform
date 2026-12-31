import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance } from "fastify";
import { auth } from "../auth.js";
import { registerBillingRoutes } from "../billing.js";
import { env } from "../config/env.js";
import { registerEntitlementRoutes } from "../entitlements.js";
import { registerOrganizationRoutes } from "../organizations.js";
import { registerPaymentRoutes } from "../payments.js";
import { registerProfileRoutes } from "../profiles.js";
import { registerProductRoutes } from "../products.js";
import type { RazorpayGateway } from "../razorpay.js";
import { registerServiceAuthRoutes } from "../service-auth.js";
import { registerSubscriptionRoutes } from "../subscriptions.js";
import { registerUsageRoutes } from "../usage.js";

type RegisterModulesOptions = {
  platformAdminEmails: ReadonlySet<string>;
  razorpayGateway: RazorpayGateway;
};

export const registerModules = (
  app: FastifyInstance,
  options: RegisterModulesOptions,
): void => {
  const { platformAdminEmails, razorpayGateway } = options;

  registerOrganizationRoutes(app);
  registerProfileRoutes(app);
  registerBillingRoutes(app, platformAdminEmails);
  registerProductRoutes(app, platformAdminEmails);
  registerEntitlementRoutes(app, platformAdminEmails);
  registerServiceAuthRoutes(app, platformAdminEmails);
  registerSubscriptionRoutes(app);
  registerUsageRoutes(app);
  app.register(async (paymentsApp) => {
    await registerPaymentRoutes(paymentsApp, razorpayGateway);
  });

  app.route({
    method: ["GET", "POST"],
    url: "/api/v1/auth/*",
    async handler(request, reply) {
      const headers = fromNodeHeaders(request.headers);
      headers.delete("content-length");

      const body =
        request.body === undefined ? undefined : JSON.stringify(request.body);
      const authRequest = new Request(
        new URL(request.url, env.BETTER_AUTH_URL),
        {
          method: request.method,
          headers,
          ...(body === undefined ? {} : { body }),
        },
      );
      const response = await auth.handler(authRequest);

      reply.status(response.status);
      response.headers.forEach((value, key) => reply.header(key, value));
      return reply.send(response.body ? await response.text() : null);
    },
  });
};
