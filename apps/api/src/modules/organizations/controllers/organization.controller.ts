import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import { parseOrganizationId } from "../shared.js";
import { createOrganizationSchema } from "../schemas/organization.schema.js";
import {
  createOrganization,
  getOrganizationForUser,
  listOrganizationsForUser,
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
