import type { FastifyInstance } from "fastify";
import { registerPrismaPlugin } from "../plugins/prisma.plugin.js";
import { registerCorsPlugin } from "../plugins/cors.plugin.js";
import { registerHelmetPlugin } from "../plugins/helmet.plugin.js";
import { registerRateLimitPlugin } from "../plugins/rate-limit.plugin.js";
import { registerSwaggerPlugin } from "../plugins/swagger.plugin.js";

export const registerPlugins = (app: FastifyInstance): void => {
  registerCorsPlugin(app);
  registerHelmetPlugin(app);
  registerRateLimitPlugin(app);
  registerSwaggerPlugin(app);
  registerPrismaPlugin(app);
};
