# Authentication

## Status

The API has Better Auth email/password registration, sign-in, email verification, and password reset at `/api/v1/auth/*`. These routes use the Prisma adapter and the project's PostgreSQL database. Email verification is required before sign-in. DevLab uses a local Mailpit SMTP service; integration tests cover verification, sign-in, password reset, session revocation, and invalid credentials.

Product backends can authenticate as registered service clients. Platform admins create, list, and revoke clients under `/api/v1/admin/products/:productId/applications/:applicationId/service-clients`. Creation returns a client ID and secret once; only a SHA-256 hash of the secret is stored. Clients are limited to an active application and product, and are assigned one or more of `entitlements:read`, `usage:read`, and `usage:write`.

`POST /api/v1/auth/service-token` accepts `clientId`, `clientSecret`, and an optional subset of the client's assigned `scopes`. It returns a random opaque bearer token valid for 15 minutes. Only a hash of each token is stored. Send it as `Authorization: Bearer <accessToken>` to entitlement and usage endpoints; the API verifies the required scope and application product on every request. A client can revoke an individual token with `POST /api/v1/auth/service-token/revoke`; platform admins can revoke the whole client, immediately invalidating all its tokens. There are no refresh tokens; clients use their stored secret to request another short-lived token.

Service credentials are confidential backend credentials. Never put a client secret or service token in a browser/mobile app, source control, or logs. Use TLS in deployed environments and rotate a compromised client by creating a replacement and revoking the old client.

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
- `POST /api/v1/auth/service-token` issues a short-lived, scope-limited service token.
- `POST /api/v1/auth/service-token/revoke` revokes the presented service token.

Better Auth manages the session cookie. Protected application routes must validate the session server-side and must not trust user or role data supplied by the client.

## Production follow-up

Before production, supply production SMTP settings through the deployment secret manager, set deployment-specific trusted origins and secure-cookie behavior, and review rate limits. Do not enable OAuth providers until provider tokens are encrypted at rest.
