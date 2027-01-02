import { hasPermission } from "../../../common/authorization/permissions.js";
import type { FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import type { OrganizationRole } from "../types/billing-account.types.js";

export const getBillingAccountUserId = async (
  request: FastifyRequest,
): Promise<string | null> => {
  return getUserId(request);
};

export const canUseOrganizationProducts = (
  role: OrganizationRole,
): boolean => hasPermission(role, "product.use");

export const canReadOrganizationBillingAccount = (
  role: OrganizationRole,
): boolean => hasPermission(role, "billing.read");

export const canWriteOrganizationBillingAccount = (
  role: OrganizationRole,
): boolean => hasPermission(role, "billing.manage");
