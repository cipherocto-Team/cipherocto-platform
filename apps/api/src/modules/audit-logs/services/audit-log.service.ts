import { hasPermission } from "../../../common/authorization/permissions.js";
import { paginate } from "../../../common/pagination/paginate.js";
import { getOrganizationForUser } from "../../organizations/index.js";
import { findAuditLogs } from "../repositories/audit-log.repository.js";
import type { AuditLogQuery } from "../schemas/audit-log.schema.js";

export const listAuditLogs = async (query: AuditLogQuery) => {
  const entries = await findAuditLogs(query);
  const { items, pagination } = paginate(
    entries,
    query.pageSize,
    (entry) => entry.id,
  );
  return { auditLogs: items, pagination };
};

export const listOrganizationAuditLogs = async (
  userId: string,
  organizationId: string,
  query: Omit<AuditLogQuery, "organizationId">,
) => {
  const membership = await getOrganizationForUser(userId, organizationId);
  if (!membership) {
    return { kind: "organization_not_found" as const };
  }
  if (!hasPermission(membership.role, "audit_logs.read")) {
    return { kind: "forbidden" as const };
  }
  return {
    kind: "listed" as const,
    ...(await listAuditLogs({ ...query, organizationId })),
  };
};
