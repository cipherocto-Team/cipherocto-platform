import type { FastifyInstance } from "fastify";
import { createProductControllers } from "../controllers/product.controller.js";

export const registerProductRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
): void => {
  const controllers = createProductControllers(platformAdminEmails);

  app.get("/api/v1/products", controllers.listPublicProducts);
  app.get("/api/v1/products/:productKey", controllers.getPublicProduct);
  app.get("/api/v1/products/:productKey/config", controllers.getConfig);
  app.put("/api/v1/admin/products/:productId/config", controllers.setConfig);
  app.get("/api/v1/admin/products", controllers.listAdminProducts);
  app.post("/api/v1/admin/products", controllers.createProduct);
  app.patch(
    "/api/v1/admin/products/:productId",
    controllers.updateProduct,
  );
  app.post(
    "/api/v1/admin/products/:productId/applications",
    controllers.createApplication,
  );
  app.patch(
    "/api/v1/admin/products/:productId/applications/:applicationId",
    controllers.updateApplication,
  );
};
