import type { FastifyInstance } from "fastify";
import { createPlanControllers } from "../controllers/plan.controller.js";

export const registerPlanRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
): void => {
  const controllers = createPlanControllers(platformAdminEmails);

  app.get("/api/v1/products/:productKey/plans", controllers.listPublicPlans);
  app.get(
    "/api/v1/admin/products/:productId/plans",
    controllers.listAdminPlans,
  );
  app.post(
    "/api/v1/admin/products/:productId/plans",
    controllers.createPlan,
  );
  app.patch(
    "/api/v1/admin/products/:productId/plans/:planId",
    controllers.updatePlan,
  );
};
