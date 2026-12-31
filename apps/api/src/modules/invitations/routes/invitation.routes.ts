import type { FastifyInstance } from "fastify";
import {
  acceptInvitationController,
  createInvitationController,
  listInvitationsController,
  resendInvitationController,
  revokeInvitationController,
} from "../controllers/invitation.controller.js";

export const registerInvitationRoutes = (app: FastifyInstance): void => {
  app.post(
    "/api/v1/organizations/:organizationId/invitations",
    createInvitationController,
  );
  app.get(
    "/api/v1/organizations/:organizationId/invitations",
    listInvitationsController,
  );
  app.post(
    "/api/v1/organizations/:organizationId/invitations/:invitationId/resend",
    resendInvitationController,
  );
  app.delete(
    "/api/v1/organizations/:organizationId/invitations/:invitationId",
    revokeInvitationController,
  );
  app.post(
    "/api/v1/organization-invitations/accept",
    acceptInvitationController,
  );
};
