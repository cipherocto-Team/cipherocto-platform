import type { FastifyReply } from "fastify";

export const invalidRequest = (reply: FastifyReply, issues: unknown) =>
  reply.code(400).send({ error: "invalid_request", issues });
