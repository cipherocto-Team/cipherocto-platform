import type { FastifyReply, FastifyRequest } from "fastify";
import { getBillingAccountUserId } from "../policies/billing-account.policy.js";
import {
  emptyBodySchema,
  organizationParamsSchema,
} from "../schemas/billing-account.schema.js";
import {
  canEnsureOrganizationBillingAccount,
  ensureOrganizationBillingAccount,
  ensurePersonalBillingAccount,
  getOrganizationBillingAccount,
  getPersonalBillingAccount,
} from "../services/billing-account.service.js";
import type { BillingAccountAccess } from "../types/billing-account.types.js";

export const replyForAccessError = (
  reply: FastifyReply,
  access: Extract<BillingAccountAccess, { statusCode: 403 | 404 }>,
) => reply.code(access.statusCode).send({ error: access.error });

export const getPersonalBillingAccountController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getBillingAccountUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const billingAccount = await getPersonalBillingAccount(userId);
  return { billingAccount };
};

export const ensurePersonalBillingAccountController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getBillingAccountUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedBody = emptyBodySchema.safeParse(request.body ?? {});
  if (!parsedBody.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedBody.error.issues,
    });
  }

  const billingAccount = await ensurePersonalBillingAccount(userId);
  return { billingAccount };
};

export const getOrganizationBillingAccountController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getBillingAccountUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedParams = organizationParamsSchema.safeParse(request.params);
  if (!parsedParams.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedParams.error.issues,
    });
  }

  const result = await getOrganizationBillingAccount(
    parsedParams.data.organizationId,
    userId,
  );
  if (result.kind === "organization_not_found") {
    return reply.code(404).send({ error: "organization_not_found" });
  }
  if (result.kind === "forbidden") {
    return reply.code(403).send({ error: "forbidden" });
  }
  return { billingAccount: result.billingAccount };
};

export const ensureOrganizationBillingAccountController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getBillingAccountUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedParams = organizationParamsSchema.safeParse(request.params);
  if (!parsedParams.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedParams.error.issues,
    });
  }

  const organizationId = parsedParams.data.organizationId;
  const access = await canEnsureOrganizationBillingAccount(
    organizationId,
    userId,
  );
  if (access.kind === "organization_not_found") {
    return reply.code(404).send({ error: "organization_not_found" });
  }
  if (access.kind === "forbidden") {
    return reply.code(403).send({ error: "forbidden" });
  }

  const parsedBody = emptyBodySchema.safeParse(request.body ?? {});
  if (!parsedBody.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedBody.error.issues,
    });
  }

  const billingAccount = await ensureOrganizationBillingAccount(organizationId);
  return { billingAccount };
};
