import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { auth } from "../../modules/auth/index.js";

export const getAuthenticatedUser = (request: FastifyRequest) =>
  auth.api.getSession({ headers: fromNodeHeaders(request.headers) });

export const getUserId = async (
  request: FastifyRequest,
): Promise<string | null> => {
  const session = await getAuthenticatedUser(request);
  return session?.user.id ?? null;
};
