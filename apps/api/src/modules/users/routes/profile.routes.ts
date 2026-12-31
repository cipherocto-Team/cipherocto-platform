import type { FastifyInstance } from "fastify";
import {
  getProfileController,
  updateProfileController,
} from "../controllers/profile.controller.js";

export const registerProfileRoutes = (app: FastifyInstance): void => {
  app.get("/api/v1/users/me/profile", getProfileController);
  app.patch("/api/v1/users/me/profile", updateProfileController);
};
