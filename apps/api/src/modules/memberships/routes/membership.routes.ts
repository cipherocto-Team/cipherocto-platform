import type { FastifyInstance } from "fastify";
import {
  listMembersController,
  removeMemberController,
  transferOwnershipController,
  updateMemberRoleController,
} from "../controllers/membership.controller.js";

export const registerMembershipRoutes = (app: FastifyInstance): void => {
  app.get(
    "/api/v1/organizations/:organizationId/members",
    listMembersController,
  );
  app.patch(
    "/api/v1/organizations/:organizationId/members/:userId/role",
    updateMemberRoleController,
  );
  app.delete(
    "/api/v1/organizations/:organizationId/members/:userId",
    removeMemberController,
  );
  app.post(
    "/api/v1/organizations/:organizationId/transfer-ownership",
    transferOwnershipController,
  );
};
