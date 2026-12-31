import { buildApp } from "./app.js";
import { env } from "../config/env.js";

const start = async (): Promise<void> => {
  const app = buildApp();

  try {
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    app.log.error({ err: error }, "Failed to start API");
    await app.close();
    process.exitCode = 1;
    return;
  }

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    app.log.info({ signal }, "Shutting down API");
    try {
      await app.close();
    } catch (error) {
      app.log.error({ err: error, signal }, "Failed to shut down API cleanly");
      process.exitCode = 1;
    }
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
};

void start();
