import type { FastifyInstance } from "fastify";
import {
  listDevicesController,
  registerDeviceController,
  removeDeviceController,
  setPushTokenController,
} from "../controllers/device.controller.js";

export const registerDeviceRoutes = (app: FastifyInstance): void => {
  app.post("/api/v1/users/me/devices", registerDeviceController);
  app.get("/api/v1/users/me/devices", listDevicesController);
  app.put(
    "/api/v1/users/me/devices/:deviceId/push-token",
    setPushTokenController,
  );
  app.delete("/api/v1/users/me/devices/:deviceId", removeDeviceController);
};
