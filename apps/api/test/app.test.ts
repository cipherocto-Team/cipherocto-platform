import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app/app.js";

describe("API foundation routes and plugins", () => {
  let app: FastifyInstance;

  beforeEach(() => {
    app = buildApp({ databaseHealthCheck: async () => undefined });
  });

  afterEach(async () => {
    await app.close();
  });

  it("returns a liveness response with security and CORS headers", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "http://localhost:5173" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["access-control-allow-origin"]).toBe(
      "http://localhost:5173",
    );
    expect(response.headers["x-ratelimit-limit"]).toBeDefined();
  });

  it("returns ready when the database check succeeds", async () => {
    const response = await app.inject({ method: "GET", url: "/ready" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ready" });
  });

  it("returns not ready when the database check fails", async () => {
    await app.close();
    app = buildApp({
      databaseHealthCheck: async () => {
        throw new Error("database unavailable");
      },
    });

    const response = await app.inject({ method: "GET", url: "/ready" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: "not_ready" });
  });

  it("serves generated OpenAPI documentation", async () => {
    const response = await app.inject({ method: "GET", url: "/docs/json" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      info: { title: "CipherOcto Core API", version: "0.1.0" },
      paths: {
        "/health": {},
        "/ready": {},
      },
    });
  });
});
