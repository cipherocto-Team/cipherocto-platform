import type { KeyObject } from "node:crypto";
import { registerAnalyticsRoutes } from "../modules/analytics/index.js";
import { registerDeviceRoutes } from "../modules/devices/index.js";
import { registerNotificationRoutes } from "../modules/notifications/index.js";
import type { FastifyInstance } from "fastify";
import { registerBillingAccountRoutes } from "../modules/billing-accounts/index.js";
import { registerPlanRoutes } from "../modules/plans/index.js";
import { registerAuthRoutes } from "../modules/auth/index.js";
import {
  registerEntitlementRoutes,
  registerGrantRoutes,
  registerOfflineRoutes,
} from "../modules/entitlements/index.js";
import { registerInvitationRoutes } from "../modules/invitations/index.js";
import { registerMembershipRoutes } from "../modules/memberships/index.js";
import { registerOrganizationRoutes } from "../modules/organizations/index.js";
import { registerPaymentRoutes } from "../modules/payments/index.js";
import { registerProductRoutes } from "../modules/products/index.js";
import { registerProfileRoutes } from "../modules/users/index.js";
import type { RazorpayGateway } from "../infrastructure/payments/razorpay.js";
import { registerServiceAuthRoutes } from "../modules/service-auth/index.js";
import { registerSubscriptionRoutes } from "../modules/subscriptions/index.js";
import { registerUsageRoutes } from "../modules/usage/index.js";
import { registerAuditLogRoutes } from "../modules/audit-logs/routes/audit-log.routes.js";

type RegisterModulesOptions = {
  platformAdminEmails: ReadonlySet<string>;
  razorpayGateway: RazorpayGateway;
  offlineSigningKey: KeyObject | null;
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
  registerGrantRoutes(app, platformAdminEmails);
  registerServiceAuthRoutes(app, platformAdminEmails);
  registerSubscriptionRoutes(app, razorpayGateway);
  registerUsageRoutes(app);
  registerAuditLogRoutes(app, platformAdminEmails);
  app.register(async (paymentsApp) => {
    await registerPaymentRoutes(paymentsApp, razorpayGateway);
  });
  registerDeviceRoutes(app);
  registerNotificationRoutes(app);
  registerAnalyticsRoutes(app);
  registerOfflineRoutes(app, options.offlineSigningKey);
  registerAuthRoutes(app);
};
