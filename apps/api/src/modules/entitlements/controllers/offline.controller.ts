import type { KeyObject } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUserId } from "../../../common/auth/require-user.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";
import { offlinePublicKey } from "../../../infrastructure/signing/offline-token.js";
import { replyForAccessError } from "../../billing-accounts/index.js";
import { offlineTokenQuerySchema } from "../schemas/offline.schema.js";
import { issueOfflineToken } from "../services/offline.service.js";

const notConfigured = (reply: FastifyReply) =>
  reply.code(503).send({ error: "offline_access_unavailable" });

export const createOfflineControllers = (key: KeyObject | null) => ({
  publicKey: async (_request: FastifyRequest, reply: FastifyReply) =>
    key
      ? { algorithm: "EdDSA", publicKey: offlinePublicKey(key) }
      : notConfigured(reply),

  token: async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = await requireUserId(request, reply);
    if (!userId) {
      return reply;
    }
    const parsed = offlineTokenQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return invalidRequest(reply, parsed.error.issues);
    }
    if (!key) {
      return notConfigured(reply);
    }
    const result = await issueOfflineToken(userId, parsed.data, key);
    if (result.kind === "access_denied") {
      return replyForAccessError(reply, result.access);
    }
    if (result.kind === "device_not_found") {
      return reply.code(404).send({ error: result.kind });
    }
    reply.header("cache-control", "no-store");
    return { token: result.token, expiresAt: result.expiresAt };
  },
});
