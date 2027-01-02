import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUserId } from "../../../common/auth/require-user.js";
import { invalidRequest } from "../../../common/http/invalid-request.js";
import {
  deviceListQuerySchema,
  deviceParamsSchema,
  pushTokenSchema,
  registerDeviceSchema,
} from "../schemas/device.schema.js";
import {
  DEVICE_LIMIT,
  listDevices,
  registerDevice,
  removeDevice,
  setPushToken,
} from "../services/device.service.js";

export const registerDeviceController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await requireUserId(request, reply);
  if (!userId) {
    return reply;
  }
  const parsed = registerDeviceSchema.safeParse(request.body);
  if (!parsed.success) {
    return invalidRequest(reply, parsed.error.issues);
  }
  const result = await registerDevice(userId, parsed.data);
  if (result.kind === "application_not_found") {
    return reply.code(404).send({ error: result.kind });
  }
  if (result.kind === "device_limit_reached") {
    return reply.code(409).send({ error: result.kind, limit: DEVICE_LIMIT });
  }
  return reply
    .code(result.kind === "created" ? 201 : 200)
    .send({ device: result.device });
};

export const listDevicesController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await requireUserId(request, reply);
  if (!userId) {
    return reply;
  }
  const parsed = deviceListQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return invalidRequest(reply, parsed.error.issues);
  }
  return listDevices(userId, parsed.data);
};

export const setPushTokenController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await requireUserId(request, reply);
  if (!userId) {
    return reply;
  }
  const params = deviceParamsSchema.safeParse(request.params);
  const body = pushTokenSchema.safeParse(request.body);
  if (!params.success || !body.success) {
    return invalidRequest(reply, [
      ...(params.success ? [] : params.error.issues),
      ...(body.success ? [] : body.error.issues),
    ]);
  }
  const result = await setPushToken(
    userId,
    params.data.deviceId,
    body.data.pushToken,
  );
  if (result.kind === "device_not_found") {
    return reply.code(404).send({ error: result.kind });
  }
  if (result.kind === "device_revoked") {
    return reply.code(409).send({ error: result.kind });
  }
  return reply.code(204).send();
};

export const removeDeviceController = async (
  request: FastifyRequest,
  reply: FastifyReply,
) => {
  const userId = await requireUserId(request, reply);
  if (!userId) {
    return reply;
  }
  const params = deviceParamsSchema.safeParse(request.params);
  if (!params.success) {
    return invalidRequest(reply, params.error.issues);
  }
  const result = await removeDevice(userId, params.data.deviceId);
  if (result.kind === "device_not_found") {
    return reply.code(404).send({ error: result.kind });
  }
  return reply.code(204).send();
};
