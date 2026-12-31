import type { FastifyRequest } from "fastify";
import { getUserId } from "../../../common/auth/session.js";

export const getProfileUserId = async (
  request: FastifyRequest,
): Promise<string | null> => getUserId(request);
