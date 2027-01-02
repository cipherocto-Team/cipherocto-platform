import { invalidRequest } from "../../../common/http/invalid-request.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import { getAuthenticatedUser } from "../../../common/auth/session.js";
import { parseOrganizationId } from "../../organizations/shared.js";
import {
  listMembersQuerySchema,
  organizationMemberParamsSchema,
  transferOwnershipSchema,
  updateMemberRoleSchema,
} from "../schemas/membership.schema.js";
import {
  changeMemberRole,
  listMembersForUser,
  removeMember,
  transferOwnership,
} from "../services/membership.service.js";

const operationErrorResponse = (
  reply: FastifyReply,
  error: string,
) => {
  if (error === "organization_not_found") {
    return reply.code(404).send({ error });
  }
  if (error === "member_not_found") {
    return reply.code(404).send({ error });
  }
  if (error === "forbidden") {
    return reply.code(403).send({ error });
  }
  return reply.code(409).send({ error });
};

export const listMembersController = async (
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

  const parsedQuery = listMembersQuerySchema.safeParse(request.query);
  if (!parsedQuery.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedQuery.error.issues,
    });
  }

  const result = await listMembersForUser(
    parsedParams.data.organizationId,
    session.user.id,
    parsedQuery.data.cursor,
    parsedQuery.data.pageSize,
  );
  if (result.kind === "organization_not_found") {
    return reply.code(404).send({ error: "organization_not_found" });
  }
  return { members: result.members, pagination: result.pagination };
};

export const updateMemberRoleController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const session = await getAuthenticatedUser(request);
  if (!session) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedParams = organizationMemberParamsSchema.safeParse(request.params);
  if (!parsedParams.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedParams.error.issues,
    });
  }
  const parsedBody = updateMemberRoleSchema.safeParse(request.body);
  if (!parsedBody.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedBody.error.issues,
    });
  }

  const { organizationId, userId } = parsedParams.data;
  const result = await changeMemberRole(
    organizationId,
    session.user.id,
    userId,
    parsedBody.data.role,
  );
  if (result.kind === "error") {
    return operationErrorResponse(reply, result.error);
  }
  return { membership: { userId, role: parsedBody.data.role } };
};

export const removeMemberController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const session = await getAuthenticatedUser(request);
  if (!session) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedParams = organizationMemberParamsSchema.safeParse(request.params);
  if (!parsedParams.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedParams.error.issues,
    });
  }

  const result = await removeMember(
    parsedParams.data.organizationId,
    session.user.id,
    parsedParams.data.userId,
  );
  if (result.kind === "error") {
    return operationErrorResponse(reply, result.error);
  }
  return reply.code(204).send();
};

export const transferOwnershipController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const session = await getAuthenticatedUser(request);
  if (!session) {
    return reply.code(401).send({ error: "unauthorized" });
  }
  const parsedParams = parseOrganizationId(request);
  const parsedBody = transferOwnershipSchema.safeParse(request.body);
  if (!parsedParams.success || !parsedBody.success) {
    return invalidRequest(reply, [
      ...(parsedParams.success ? [] : parsedParams.error.issues),
      ...(parsedBody.success ? [] : parsedBody.error.issues),
    ]);
  }

  const { organizationId } = parsedParams.data;
  const result = await transferOwnership(
    organizationId,
    session.user.id,
    parsedBody.data.userId,
  );
  if (result.kind === "error") {
    return operationErrorResponse(reply, result.error);
  }
  return { organizationId, ownerUserId: parsedBody.data.userId };
};
