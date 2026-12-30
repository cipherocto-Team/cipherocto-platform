# Authentication

## Status

The API has Better Auth email/password registration, sign-in, email verification, and password reset at `/api/v1/auth/*`. These routes use the Prisma adapter and the project's PostgreSQL database. Email verification is required before sign-in. DevLab uses a local Mailpit SMTP service; integration tests cover verification, sign-in, password reset, session revocation, and invalid credentials.

## Configuration

- `BETTER_AUTH_SECRET` is required and must be at least 32 characters.
- `BETTER_AUTH_URL` is the canonical API origin; set it explicitly in every environment.
- `DATABASE_URL` points to the API database.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, and `SMTP_FROM` configure the SMTP transport. `SMTP_USERNAME` and `SMTP_PASSWORD` must either both be set or both be omitted.
- Mailpit runs locally at `http://127.0.0.1:8025` with SMTP on `127.0.0.1:1025`; start it with `pnpm mail:up`.
- Password-reset tokens expire after one hour, and Better Auth revokes existing sessions after a successful reset.
- Better Auth creates UUIDs with `crypto.randomUUID()` to match Prisma's UUID columns.
- `.env` is local and ignored by Git. Production secrets must be supplied by the deployment secret manager.

Passwords are handled by Better Auth's password hashing. Never log or return them.

## Tested endpoints

- `POST /api/v1/auth/sign-up/email` accepts `name`, `email`, and `password`, then sends a verification email.
- `POST /api/v1/auth/sign-in/email` accepts `email` and `password`.
- `GET /api/v1/auth/verify-email` verifies the token sent by email.
- `POST /api/v1/auth/request-password-reset` sends a reset link.
- `POST /api/v1/auth/reset-password` accepts the reset `token` and `newPassword`.

Better Auth manages the session cookie. Protected application routes must validate the session server-side and must not trust user or role data supplied by the client.

## Production follow-up

Before production, supply production SMTP settings through the deployment secret manager, set deployment-specific trusted origins and secure-cookie behavior, and review rate limits. Do not enable OAuth providers until provider tokens are encrypted at rest.
