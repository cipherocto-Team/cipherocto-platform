import type { FastifyInstance } from "fastify";
import { createServiceAuthControllers } from "../controllers/service-auth.controller.js";

export const registerServiceAuthRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
): void => {
  const controllers = createServiceAuthControllers(platformAdminEmails);

  app.post(
    "/api/v1/admin/products/:productId/applications/:applicationId/service-clients",
    controllers.createServiceClient,
  );
  app.get(
    "/api/v1/admin/products/:productId/applications/:applicationId/service-clients",
    controllers.listServiceClients,
  );
  app.post(
    "/api/v1/admin/products/:productId/applications/:applicationId/service-clients/:serviceClientId/revoke",
    controllers.revokeServiceClient,
  );
  app.post("/api/v1/auth/service-token", controllers.issueToken);
  app.post("/api/v1/auth/service-token/revoke", controllers.revokeToken);
};
