import { buildApp } from "./app.js";

const start = async (): Promise<void> => {
  const app = buildApp();

  try {
    const port = Number(process.env.PORT ?? "3000");
    await app.listen({ host: "127.0.0.1", port });
  } catch (error) {
    app.log.error({ err: error }, "Failed to start API");
    process.exitCode = 1;
  }
};

void start();
