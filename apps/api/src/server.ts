import Fastify from "fastify";

const app = Fastify({ logger: true });

app.get("/health", async () => ({ status: "ok" }));

const start = async (): Promise<void> => {
  try {
    const port = Number(process.env.PORT ?? "3000");
    await app.listen({ host: "127.0.0.1", port });
  } catch (error) {
    app.log.error({ err: error }, "Failed to start API");
    process.exitCode = 1;
  }
};

void start();
