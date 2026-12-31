import { fromNodeHeaders } from "better-auth/node";
import type { FastifyReply, FastifyRequest } from "fastify";
import { env } from "../../../config/env.js";
import { auth } from "../services/auth.service.js";

export const handleAuthRequest = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const headers = fromNodeHeaders(request.headers);
  headers.delete("content-length");

  const body =
    request.body === undefined ? undefined : JSON.stringify(request.body);
  const authRequest = new Request(new URL(request.url, env.BETTER_AUTH_URL), {
    method: request.method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
  const response = await auth.handler(authRequest);

  reply.status(response.status);
  response.headers.forEach((value, key) => reply.header(key, value));
  return reply.send(response.body ? await response.text() : null);
};
