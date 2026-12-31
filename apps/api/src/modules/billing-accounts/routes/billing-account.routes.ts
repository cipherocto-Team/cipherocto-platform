import type { FastifyInstance } from "fastify";
import {
  ensureOrganizationBillingAccountController,
  ensurePersonalBillingAccountController,
  getOrganizationBillingAccountController,
  getPersonalBillingAccountController,
} from "../controllers/billing-account.controller.js";

export const registerBillingAccountRoutes = (
  app: FastifyInstance,
): void => {
  app.get(
    "/api/v1/users/me/billing-account",
    getPersonalBillingAccountController,
  );
  app.put(
    "/api/v1/users/me/billing-account",
    ensurePersonalBillingAccountController,
  );
  app.get(
    "/api/v1/organizations/:organizationId/billing-account",
    getOrganizationBillingAccountController,
  );
  app.put(
    "/api/v1/organizations/:organizationId/billing-account",
    ensureOrganizationBillingAccountController,
  );
};
