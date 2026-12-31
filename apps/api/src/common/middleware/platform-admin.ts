import type { FastifyReply, FastifyRequest } from "fastify";
import { getAuthenticatedUser } from "../auth/session.js";

export const requirePlatformAdmin = async (
  request: FastifyRequest,
  reply: FastifyReply,
  platformAdminEmails: ReadonlySet<string>,
): Promise<string | null> => {
  const session = await getAuthenticatedUser(request);

  if (!session) {
    reply.code(401).send({ error: "unauthorized" });
    return null;
  }

  if (
    !session.user.emailVerified ||
    !platformAdminEmails.has(session.user.email.toLowerCase())
  ) {
    reply.code(403).send({ error: "forbidden" });
    return null;
  }

  return session.user.id;
};
