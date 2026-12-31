import type { FastifyInstance } from "fastify";
import { createEntitlementControllers } from "../controllers/entitlement.controller.js";

export const registerEntitlementRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
): void => {
  const controllers = createEntitlementControllers(platformAdminEmails);

  app.get(
    "/api/v1/admin/products/:productId/features",
    controllers.listProductFeatures,
  );
  app.post(
    "/api/v1/admin/products/:productId/features",
    controllers.createFeature,
  );
  app.get(
    "/api/v1/admin/products/:productId/plans/:planId/features",
    controllers.listPlanFeatures,
  );
  app.put(
    "/api/v1/admin/products/:productId/plans/:planId/features/:featureId",
    controllers.setPlanFeature,
  );
  app.delete(
    "/api/v1/admin/products/:productId/plans/:planId/features/:featureId",
    controllers.removePlanFeature,
  );
  app.get(
    "/api/v1/billing-accounts/:billingAccountId/entitlements",
    controllers.listBillingAccountEntitlements,
  );
};
