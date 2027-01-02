import {
  permissionsForRole,
  rolePermissions,
} from "../../../common/authorization/permissions.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import { parseOrganizationId } from "../shared.js";
import {
  createOrganizationSchema,
  updateOrganizationSchema,
} from "../schemas/organization.schema.js";
import {
  createOrganization,
  getOrganizationForUser,
  listOrganizationsForUser,
  updateOrganization,
} from "../services/organization.service.js";

export const createOrganizationController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedBody = createOrganizationSchema.safeParse(request.body);
  if (!parsedBody.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedBody.error.issues,
    });
  }

  const result = await createOrganization(userId, parsedBody.data);
  return reply.code(201).send(result);
};

export const listOrganizationsController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const organizations = await listOrganizationsForUser(userId);
  return { organizations };
};

export const getOrganizationController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedParams = parseOrganizationId(request);
  if (!parsedParams.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedParams.error.issues,
    });
  }

  const result = await getOrganizationForUser(
    userId,
    parsedParams.data.organizationId,
  );
  if (!result) {
    return reply.code(404).send({ error: "organization_not_found" });
  }

  return result;
};

export const updateOrganizationController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }
  const parsedParams = parseOrganizationId(request);
  const parsedBody = updateOrganizationSchema.safeParse(request.body);
  if (!parsedParams.success || !parsedBody.success) {
    return invalidRequest(reply, [
      ...(parsedParams.success ? [] : parsedParams.error.issues),
      ...(parsedBody.success ? [] : parsedBody.error.issues),
    ]);
  }
  const result = await updateOrganization(
    userId,
    parsedParams.data.organizationId,
    parsedBody.data,
  );
  if (result.kind === "organization_not_found") {
    return reply.code(404).send({ error: result.kind });
  }
  if (result.kind === "forbidden") {
    return reply.code(403).send({ error: result.kind });
  }
  return { organization: result.organization };
};

// Returns the caller's role, or replies with the error and returns null.
const requireMembership = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getUserId(request);
  if (!userId) {
    reply.code(401).send({ error: "unauthorized" });
    return null;
  }
  const parsedParams = parseOrganizationId(request);
  if (!parsedParams.success) {
    invalidRequest(reply, parsedParams.error.issues);
    return null;
  }
  const membership = await getOrganizationForUser(
    userId,
    parsedParams.data.organizationId,
  );
  if (!membership) {
    reply.code(404).send({ error: "organization_not_found" });
    return null;
  }
  return membership.role;
};

export const listRolesController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  if (!(await requireMembership(request, reply))) {
    return reply;
  }
  return { roles: rolePermissions() };
};

export const getMyPermissionsController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const role = await requireMembership(request, reply);
  if (!role) {
    return reply;
  }
  return { role, permissions: permissionsForRole(role) };
};
