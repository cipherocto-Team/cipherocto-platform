import { buildApp } from "./app.js";
import { env } from "../config/env.js";

const start = async (): Promise<void> => {
  const app = buildApp();

  try {
    await app.listen({ host: "127.0.0.1", port: env.PORT });
  } catch (error) {
    app.log.error({ err: error }, "Failed to start API");
    process.exitCode = 1;
  }
};

void start();
