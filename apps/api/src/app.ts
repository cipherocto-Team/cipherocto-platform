import Fastify, { type FastifyInstance } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "./auth.js";
import { registerBillingRoutes } from "./billing.js";
import { env } from "./config/env.js";
import { registerEntitlementRoutes } from "./entitlements.js";
import { registerOrganizationRoutes } from "./organizations.js";
import { registerPaymentRoutes } from "./payments.js";
import { registerProfileRoutes } from "./profiles.js";
import { registerProductRoutes } from "./products.js";
import { createRazorpayGateway, type RazorpayGateway } from "./razorpay.js";
import { registerSubscriptionRoutes } from "./subscriptions.js";
import { registerUsageRoutes } from "./usage.js";

export const buildApp = (options: {
  platformAdminEmails?: ReadonlySet<string>;
  razorpayGateway?: RazorpayGateway;
} = {}): FastifyInstance => {
  const app = Fastify({
    logger: {
      redact: {
        paths: ["req.url"],
        censor: "[REDACTED]",
      },
    },
  });

  app.get("/health", async () => ({ status: "ok" }));

  const platformAdminEmails =
    options.platformAdminEmails ?? new Set(env.PLATFORM_ADMIN_EMAILS);
  registerOrganizationRoutes(app);
  registerProfileRoutes(app);
  registerBillingRoutes(app, platformAdminEmails);
  registerProductRoutes(app, platformAdminEmails);
  registerEntitlementRoutes(app, platformAdminEmails);
  registerSubscriptionRoutes(app);
  registerUsageRoutes(app);
  const razorpayGateway =
    options.razorpayGateway ??
    createRazorpayGateway({
      ...(env.RAZORPAY_KEY_ID ? { keyId: env.RAZORPAY_KEY_ID } : {}),
      ...(env.RAZORPAY_KEY_SECRET
        ? { keySecret: env.RAZORPAY_KEY_SECRET }
        : {}),
      ...(env.RAZORPAY_WEBHOOK_SECRET
        ? { webhookSecret: env.RAZORPAY_WEBHOOK_SECRET }
        : {}),
    });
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

  return app;
};
