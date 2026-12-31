import type { FastifyReply, FastifyRequest } from "fastify";
import { getAuthenticatedUser } from "../../../common/auth/session.js";
import { parseOrganizationId } from "../../organizations/shared.js";
import {
  acceptInvitationSchema,
  createInvitationSchema,
  listInvitationsQuerySchema,
  organizationInvitationParamsSchema,
} from "../schemas/invitation.schema.js";
import {
  acceptOrganizationInvitation,
  createOrganizationInvitation,
  listOrganizationInvitations,
  resendOrganizationInvitation,
  revokeOrganizationInvitation,
} from "../services/invitation.service.js";

const sendInvitationError = (
  reply: FastifyReply,
  error: string,
) => {
  if (error === "organization_not_found" || error === "invitation_not_found") {
    return reply.code(404).send({ error });
  }
  if (error === "forbidden" || error === "email_not_verified") {
    return reply.code(403).send({ error });
  }
  if (error === "invitation_email_delivery_failed") {
    return reply.code(502).send({ error });
  }
  return reply.code(409).send({ error });
};

const logInvitationEmailError = (
  request: FastifyRequest,
  result: { error: unknown; invitationId: string },
): void => {
  request.log.error(
    { err: result.error, invitationId: result.invitationId },
    "Organization invitation email delivery failed",
  );
};

export const createInvitationController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const session = await getAuthenticatedUser(request);
  if (!session) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedParams = parseOrganizationId(request);
  if (!parsedParams.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedParams.error.issues,
    });
  }
  const parsedBody = createInvitationSchema.safeParse(request.body);
  if (!parsedBody.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedBody.error.issues,
    });
  }

  const result = await createOrganizationInvitation(
    parsedParams.data.organizationId,
    session.user.id,
    parsedBody.data,
  );
  if (result.kind === "error") {
    return sendInvitationError(reply, result.error);
  }
  if (result.kind === "email_error") {
    logInvitationEmailError(request, result);
    return sendInvitationError(reply, "invitation_email_delivery_failed");
  }
  return reply.code(201).send({ invitation: result.invitation });
};

export const listInvitationsController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const session = await getAuthenticatedUser(request);
  if (!session) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedParams = parseOrganizationId(request);
  if (!parsedParams.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedParams.error.issues,
    });
  }
  const parsedQuery = listInvitationsQuerySchema.safeParse(request.query);
  if (!parsedQuery.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedQuery.error.issues,
    });
  }

  const result = await listOrganizationInvitations(
    parsedParams.data.organizationId,
    session.user.id,
    parsedQuery.data.cursor,
    parsedQuery.data.pageSize,
  );
  if (result.kind === "error") {
    return sendInvitationError(reply, result.error);
  }
  return { invitations: result.invitations, pagination: result.pagination };
};

export const resendInvitationController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const session = await getAuthenticatedUser(request);
  if (!session) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedParams = organizationInvitationParamsSchema.safeParse(
    request.params,
  );
  if (!parsedParams.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedParams.error.issues,
    });
  }

  const result = await resendOrganizationInvitation(
    parsedParams.data.organizationId,
    parsedParams.data.invitationId,
    session.user.id,
  );
  if (result.kind === "error") {
    return sendInvitationError(reply, result.error);
  }
  if (result.kind === "email_error") {
    logInvitationEmailError(request, result);
    return sendInvitationError(reply, "invitation_email_delivery_failed");
  }
  return { invitation: result.invitation };
};

export const revokeInvitationController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const session = await getAuthenticatedUser(request);
  if (!session) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedParams = organizationInvitationParamsSchema.safeParse(
    request.params,
  );
  if (!parsedParams.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedParams.error.issues,
    });
  }

  const result = await revokeOrganizationInvitation(
    parsedParams.data.organizationId,
    parsedParams.data.invitationId,
    session.user.id,
  );
  if (result.kind === "error") {
    return sendInvitationError(reply, result.error);
  }
  return reply.code(204).send();
};

export const acceptInvitationController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const session = await getAuthenticatedUser(request);
  if (!session) {
    return reply.code(401).send({ error: "unauthorized" });
  }
  if (!session.user.emailVerified) {
    return sendInvitationError(reply, "email_not_verified");
  }

  const parsedBody = acceptInvitationSchema.safeParse(request.body);
  if (!parsedBody.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedBody.error.issues,
    });
  }

  const result = await acceptOrganizationInvitation(
    parsedBody.data.token,
    session.user.id,
    session.user.email,
  );
  if (result.kind === "error") {
    return sendInvitationError(reply, result.error);
  }
  return reply.code(200).send({
    organizationId: result.organizationId,
    role: result.role,
  });
};
