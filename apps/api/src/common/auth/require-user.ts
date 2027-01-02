import type { FastifyReply, FastifyRequest } from "fastify";
import { getUserId } from "./session.js";

// Returns the signed-in user, or replies 401 and returns null.
export const requireUserId = async (
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<string | null> => {
  const userId = await getUserId(request);
  if (!userId) {
    reply.code(401).send({ error: "unauthorized" });
  }
  return userId;
};
