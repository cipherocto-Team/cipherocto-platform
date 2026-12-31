import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { auth } from "../../auth/index.js";
import type { OrganizationRole } from "../types/billing-account.types.js";

export const getBillingAccountUserId = async (
  request: FastifyRequest,
): Promise<string | null> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });
  return session?.user.id ?? null;
};

export const canReadOrganizationBillingAccount = (
  role: OrganizationRole,
): boolean => role !== "MEMBER";

export const canWriteOrganizationBillingAccount = (
  role: OrganizationRole,
): boolean => role === "OWNER";
