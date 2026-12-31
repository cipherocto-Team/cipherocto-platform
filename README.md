# CipherOcto Core

CipherOcto Core is a TypeScript modular monolith built as a pnpm workspace. Its
Fastify API uses PostgreSQL through Prisma, validates configuration and request
inputs with Zod, and runs its tests with Vitest.

## Requirements

- Node.js 24 or a compatible current LTS release
- pnpm 12.31.0
- PostgreSQL, configured with the `DATABASE_URL` in the local environment

## Local setup

1. Copy `.env.example` to `.env` and set local PostgreSQL credentials and a
   random `BETTER_AUTH_SECRET` of at least 32 characters. Do not commit `.env`.
2. Install dependencies and generate the Prisma client:

   ```sh
   pnpm install
   pnpm db:generate
   ```

3. Start the API:

   ```sh
   pnpm dev:api
   ```

The API listens on `HOST` and `PORT` (defaults: `0.0.0.0:3000`). Configure
`CORS_ORIGINS` as a comma-separated list of allowed frontend origins,
`RATE_LIMIT_MAX` and `RATE_LIMIT_WINDOW_MS` for request limits, and `LOG_LEVEL`
for structured request logging.

## Operational endpoints

- `GET /health` reports that the API process is running.
- `GET /ready` checks database connectivity and returns `503` if the database
  is unavailable.
- `/docs` serves the generated OpenAPI/Swagger UI; `/docs/json` serves its
  OpenAPI document.

The API closes its Prisma connection during graceful shutdown on `SIGINT` and
`SIGTERM`. Security headers, CORS, and rate limiting are registered centrally
for API routes.

## Workspace checks

Run these commands from the repository root:

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

The API test suite runs test files sequentially because its integration tests
share a PostgreSQL database.
