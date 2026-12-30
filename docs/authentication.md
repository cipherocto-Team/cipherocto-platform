# Authentication

## Status

The API has Better Auth email/password registration and sign-in at `/api/v1/auth/*`. These routes use the Prisma adapter and the project's PostgreSQL database. Local integration tests cover successful registration and sign-in, session-cookie issuance, and rejection of an incorrect password.

Email delivery is not configured. Email verification is therefore not required during local registration, and password-reset email flows are not ready for production.

## Configuration

- `BETTER_AUTH_SECRET` is required and must be at least 32 characters.
- `BETTER_AUTH_URL` is the canonical API origin; set it explicitly in every environment.
- `DATABASE_URL` points to the API database.
- Better Auth creates UUIDs with `crypto.randomUUID()` to match Prisma's UUID columns.
- `.env` is local and ignored by Git. Production secrets must be supplied by the deployment secret manager.

Passwords are handled by Better Auth's password hashing. Never log or return them.

## Tested endpoints

- `POST /api/v1/auth/sign-up/email` accepts `name`, `email`, and `password`.
- `POST /api/v1/auth/sign-in/email` accepts `email` and `password`.

Better Auth manages the session cookie. Protected application routes must validate the session server-side and must not trust user or role data supplied by the client.

## Production follow-up

Before production, configure and test email verification and password-reset delivery, require verified email where appropriate, set deployment-specific trusted origins and secure-cookie behavior, and review rate limits. Do not enable OAuth providers until provider tokens are encrypted at rest.
