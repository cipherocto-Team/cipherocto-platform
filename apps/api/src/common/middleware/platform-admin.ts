import { fromNodeHeaders } from "better-auth/node";
import type { FastifyReply, FastifyRequest } from "fastify";
import { auth } from "../../modules/auth/index.js";

export const requirePlatformAdmin = async (
  request: FastifyRequest,
  reply: FastifyReply,
  platformAdminEmails: ReadonlySet<string>,
): Promise<boolean> => {
  const session = await auth.api.getSession({
    headers: fromNodeHeaders(request.headers),
  });

  if (!session) {
    reply.code(401).send({ error: "unauthorized" });
    return false;
  }

  if (
    !session.user.emailVerified ||
    !platformAdminEmails.has(session.user.email.toLowerCase())
  ) {
    reply.code(403).send({ error: "forbidden" });
    return false;
  }

  return true;
};
