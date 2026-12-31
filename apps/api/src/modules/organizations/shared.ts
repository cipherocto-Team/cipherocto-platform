import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { auth } from "../auth/index.js";

export const organizationParamsSchema = z.object({
  organizationId: z.string().uuid(),
});

export const getAuthenticatedUser = async (request: FastifyRequest) =>
  auth.api.getSession({ headers: fromNodeHeaders(request.headers) });

export const getUserId = async (request: FastifyRequest): Promise<string | null> => {
  const session = await getAuthenticatedUser(request);
  return session?.user.id ?? null;
};

export const parseOrganizationId = (request: FastifyRequest) =>
  organizationParamsSchema.safeParse(request.params);
