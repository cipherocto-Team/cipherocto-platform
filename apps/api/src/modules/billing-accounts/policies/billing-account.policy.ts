import type { FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";
import type { OrganizationRole } from "../types/billing-account.types.js";

export const getBillingAccountUserId = async (
  request: FastifyRequest,
): Promise<string | null> => {
  return getUserId(request);
};

export const canReadOrganizationBillingAccount = (
  role: OrganizationRole,
): boolean => role !== "MEMBER";

export const canWriteOrganizationBillingAccount = (
  role: OrganizationRole,
): boolean => role === "OWNER";
