import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUserId } from "../../../common/auth/require-user.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";
import { updatePreferencesSchema } from "../schemas/preference.schema.js";
import {
  getPreferences,
  updatePreferences,
} from "../services/preference.service.js";

export const getPreferencesController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await requireUserId(request, reply);
  if (!userId) {
    return reply;
  }
  return { preferences: await getPreferences(userId) };
};

export const updatePreferencesController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await requireUserId(request, reply);
  if (!userId) {
    return reply;
  }
  const parsed = updatePreferencesSchema.safeParse(request.body);
  if (!parsed.success) {
    return invalidRequest(reply, parsed.error.issues);
  }
  return { preferences: await updatePreferences(userId, parsed.data) };
};
