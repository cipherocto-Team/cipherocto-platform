import type { FastifyInstance } from "fastify";
import { ingestEventsController } from "../controllers/analytics.controller.js";

export const registerAnalyticsRoutes = (app: FastifyInstance): void => {
  app.post("/api/v1/analytics/events", ingestEventsController);
};
