import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUserId } from "../../../common/auth/require-user.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";
import { ingestEventsSchema } from "../schemas/analytics.schema.js";
import { ingestEvents } from "../services/analytics.service.js";

// Sign-in keeps out anonymous spam; the user is not stored with the events.
export const ingestEventsController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  if (!(await requireUserId(request, reply))) {
    return reply;
  }
  const parsed = ingestEventsSchema.safeParse(request.body);
  if (!parsed.success) {
    return invalidRequest(reply, parsed.error.issues);
  }
  const result = await ingestEvents(parsed.data);
  if (result.kind === "application_not_found") {
    return reply.code(404).send({ error: result.kind });
  }
  return reply.code(202).send({ accepted: result.count });
};
