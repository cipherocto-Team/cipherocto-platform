import type { KeyObject } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { createOfflineControllers } from "../controllers/offline.controller.js";

export const registerOfflineRoutes = (
  app: FastifyInstance,
  key: KeyObject | null,
): void => {
  const controllers = createOfflineControllers(key);
  app.get("/api/v1/entitlements/offline-key", controllers.publicKey);
  app.get("/api/v1/entitlements/offline-token", controllers.token);
};
