import type { FastifyInstance } from "fastify";
import { createUsageControllers } from "../controllers/usage.controller.js";

export const registerUsageRoutes = (app: FastifyInstance): void => {
  const controllers = createUsageControllers();

  app.post(
    "/api/v1/billing-accounts/:billingAccountId/usage",
    controllers.recordUsage,
  );
  app.get(
    "/api/v1/billing-accounts/:billingAccountId/usage",
    controllers.getUsage,
  );
};
