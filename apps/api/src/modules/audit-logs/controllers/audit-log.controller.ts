import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";
import { requirePlatformAdmin } from "../../../common/middleware/platform-admin.js";
import { parseOrganizationId } from "../../organizations/shared.js";
import {
  adminAuditLogQuerySchema,
  auditLogQuerySchema,
} from "../schemas/audit-log.schema.js";
import {
  listAuditLogs,
  listOrganizationAuditLogs,
} from "../services/audit-log.service.js";

export const createAuditLogControllers = (
  platformAdminEmails: ReadonlySet<string>,
) => ({
  listForOrganization: async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const userId = await getUserId(request);
    if (!userId) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const parsedParams = parseOrganizationId(request);
    const parsedQuery = auditLogQuerySchema.safeParse(request.query);
    if (!parsedParams.success || !parsedQuery.success) {
      return invalidRequest(reply, [
        ...(parsedParams.success ? [] : parsedParams.error.issues),
        ...(parsedQuery.success ? [] : parsedQuery.error.issues),
      ]);
    }

    const result = await listOrganizationAuditLogs(
      userId,
      parsedParams.data.organizationId,
      parsedQuery.data,
    );
    if (result.kind === "organization_not_found") {
      return reply.code(404).send({ error: "organization_not_found" });
    }
    if (result.kind === "forbidden") {
      return reply.code(403).send({ error: "forbidden" });
    }
    return { auditLogs: result.auditLogs, pagination: result.pagination };
  },

  listForPlatform: async (request: FastifyRequest, reply: FastifyReply) => {
    if (!(await requirePlatformAdmin(request, reply, platformAdminEmails))) {
      return;
    }
    const parsedQuery = adminAuditLogQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return invalidRequest(reply, parsedQuery.error.issues);
    }
    return listAuditLogs(parsedQuery.data);
  },
});
