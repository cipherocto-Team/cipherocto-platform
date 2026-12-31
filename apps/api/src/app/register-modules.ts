import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance } from "fastify";
import { auth } from "../modules/auth/auth.js";
import { registerBillingAccountRoutes } from "../modules/billing-accounts/billing-accounts.js";
import { registerPlanRoutes } from "../modules/plans/plans.js";
import { env } from "../config/env.js";
import { registerEntitlementRoutes } from "../modules/entitlements/entitlements.js";
import { registerInvitationRoutes } from "../modules/invitations/invitations.js";
import { registerMembershipRoutes } from "../modules/memberships/memberships.js";
import { registerOrganizationRoutes } from "../modules/organizations/organizations.js";
import { registerPaymentRoutes } from "../modules/payments/payments.js";
import { registerProductRoutes } from "../modules/products/products.js";
import { registerProfileRoutes } from "../modules/users/profiles.js";
import type { RazorpayGateway } from "../infrastructure/payments/razorpay.js";
import { registerServiceAuthRoutes } from "../modules/service-auth/service-auth.js";
import { registerSubscriptionRoutes } from "../modules/subscriptions/subscriptions.js";
import { registerUsageRoutes } from "../modules/usage/usage.js";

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
  registerMembershipRoutes(app);
  registerInvitationRoutes(app);
  registerProfileRoutes(app);
  registerBillingAccountRoutes(app);
  registerPlanRoutes(app, platformAdminEmails);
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
