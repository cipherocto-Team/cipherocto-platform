import type { FastifyInstance } from "fastify";
import {
  createOrganizationController,
  getMyPermissionsController,
  listRolesController,
  updateOrganizationController,
  getOrganizationController,
  listOrganizationsController,
} from "../controllers/organization.controller.js";

export const registerOrganizationRoutes = (app: FastifyInstance): void => {
  app.post("/api/v1/organizations", createOrganizationController);
  app.get("/api/v1/organizations", listOrganizationsController);
  app.get(
    "/api/v1/organizations/:organizationId",
    getOrganizationController,
  );
  app.patch(
    "/api/v1/organizations/:organizationId",
    updateOrganizationController,
  );
  app.get(
    "/api/v1/organizations/:organizationId/roles",
    listRolesController,
  );
  app.get(
    "/api/v1/organizations/:organizationId/permissions/me",
    getMyPermissionsController,
  );
};
