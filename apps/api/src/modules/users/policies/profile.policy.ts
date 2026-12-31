import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { auth } from "../../auth/index.js";

export const getProfileUserId = async (
  request: FastifyRequest,
): Promise<string | null> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });
  return session?.user.id ?? null;
};
