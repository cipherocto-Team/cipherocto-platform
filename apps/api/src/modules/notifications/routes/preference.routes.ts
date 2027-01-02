import type { FastifyInstance } from "fastify";
import {
  getPreferencesController,
  updatePreferencesController,
} from "../controllers/preference.controller.js";

export const registerNotificationRoutes = (app: FastifyInstance): void => {
  const path = "/api/v1/users/me/notification-preferences";
  app.get(path, getPreferencesController);
  app.patch(path, updatePreferencesController);
};
