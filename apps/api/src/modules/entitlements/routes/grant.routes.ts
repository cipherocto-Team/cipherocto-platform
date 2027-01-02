import type { FastifyInstance } from "fastify";
import { createGrantControllers } from "../controllers/grant.controller.js";

export const registerGrantRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
): void => {
  const controllers = createGrantControllers(platformAdminEmails);
  const adminPath = "/api/v1/admin/billing-accounts/:billingAccountId/entitlements";

  app.post(
    "/api/v1/billing-accounts/:billingAccountId/trials",
    controllers.startTrial,
  );
  app.post(adminPath, controllers.createGrant);
  app.get(adminPath, controllers.listGrants);
  app.delete(`${adminPath}/:grantId`, controllers.revokeGrant);
};
