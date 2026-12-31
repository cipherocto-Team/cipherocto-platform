import type { FastifyReply, FastifyRequest } from "fastify";
import { getProfileUserId } from "../policies/profile.policy.js";
import { updateProfileSchema } from "../schemas/profile.schema.js";
import {
  getProfileForUser,
  updateProfileForUser,
} from "../services/profile.service.js";

export const getProfileController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getProfileUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const profile = await getProfileForUser(userId);
  return { profile };
};

export const updateProfileController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await getProfileUserId(request);
  if (!userId) {
    return reply.code(401).send({ error: "unauthorized" });
  }

  const parsedBody = updateProfileSchema.safeParse(request.body);
  if (!parsedBody.success) {
    return reply.code(400).send({
      error: "invalid_request",
      issues: parsedBody.error.issues,
    });
  }

  const profile = await updateProfileForUser(userId, parsedBody.data);
  return { profile };
};
