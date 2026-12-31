import type { FastifyInstance } from "fastify";
import { createAuditLogControllers } from "../controllers/audit-log.controller.js";

export const registerAuditLogRoutes = (
  app: FastifyInstance,
  platformAdminEmails: ReadonlySet<string>,
): void => {
  const controllers = createAuditLogControllers(platformAdminEmails);

  app.get(
    "/api/v1/organizations/:organizationId/audit-logs",
    controllers.listForOrganization,
  );
  app.get("/api/v1/admin/audit-logs", controllers.listForPlatform);
};
