# CipherOcto Core Architecture

## Status

This document describes the intended architecture. The current repository has a pnpm workspace, a Fastify API with health, Better Auth email/password, organization routes, and product and billing catalogs, and Prisma configured for a project-isolated database in the existing DevLab PostgreSQL service. Local email verification, password reset, and organization invitations use SMTP/Mailpit; production SMTP credentials are not configured. Organization creation and member management, invitation lifecycle, product/application catalog management, profile preferences, billing-account/plan foundations, pending subscription requests, Razorpay order/webhook processing, subscription-backed entitlements, subscription-period usage metering, and scoped service authentication are implemented. Frontend applications, and refunds are not implemented yet.

Organization invitations are sent to normalized email addresses and expire after seven days. Owners may invite, view, resend, and revoke all invitations; admins may manage member invitations only; members cannot manage invitations. Resending rotates the token and resets its expiry. Acceptance requires a signed-in, email-verified account matching the invited address. Only owners may change member roles; admins may remove members, while owners may remove any non-owner. Non-owner members may leave; an owner cannot leave or be removed, and must first transfer ownership with `POST /api/v1/organizations/:organizationId/transfer-ownership` to an existing member, which makes the previous owner an admin. Owners and admins rename an organization with `PATCH /api/v1/organizations/:organizationId`. Role permissions are fixed and defined in `apps/api/src/common/authorization/permissions.ts`; members can read them at `GET .../roles` and their own at `GET .../permissions/me`. Custom roles are not supported.

The product registry exposes active products and applications publicly. Product and application lifecycle changes require an authenticated, email-verified account whose address is configured in `PLATFORM_ADMIN_EMAILS`; new records start as drafts. Configure this comma-separated allowlist through the deployment secret/configuration mechanism, not in source control.

Catalog routes are `GET /api/v1/products` and `GET /api/v1/products/:productKey`. Platform-admin routes are `GET` and `POST /api/v1/admin/products`, `PATCH /api/v1/admin/products/:productId`, `POST /api/v1/admin/products/:productId/applications`, and `PATCH /api/v1/admin/products/:productId/applications/:applicationId`. Lists use `pageSize` (maximum 100) and a `cursor`; product and application keys are lowercase URL-safe slugs.

Personal profile preferences are private to the authenticated user. `GET /api/v1/users/me/profile` returns the current user's locale and time zone preferences, or `null` before a profile is created. `PATCH /api/v1/users/me/profile` creates or updates those preferences; send `null` for a field to clear it. Authentication name, email, and image remain on the identity record.

Billing accounts belong to either one user or one organization. Users can `GET` or idempotently `PUT /api/v1/users/me/billing-account` for their personal account. Organization owners can `PUT /api/v1/organizations/:organizationId/billing-account`; owners and admins can `GET` it, while regular members are forbidden. Platform admins manage product plans through `GET` and `POST /api/v1/admin/products/:productId/plans` and `PATCH /api/v1/admin/products/:productId/plans/:planId`. Public `GET /api/v1/products/:productKey/plans` exposes only active plans for an active product. Plans start as drafts; activating a plan requires an active product, a plan cannot return to draft after activation or retirement, and pricing cannot be changed after it leaves draft. Prices use minor currency units and monthly or yearly billing intervals.

An authorized billing-account owner creates a pending subscription with `POST /api/v1/billing-accounts/:billingAccountId/subscriptions`, supplying a plan ID and an `Idempotency-Key` header. `GET` on that path is cursor-paginated. Organization admins can read subscriptions but only owners can create or cancel them. `POST /api/v1/billing-accounts/:billingAccountId/subscriptions/:subscriptionId/checkout` creates or reuses a Razorpay order for a paid pending subscription; it returns only the public key ID, order ID, amount, currency, and receipt. `POST /api/v1/payments/razorpay/webhook` verifies the signature against the exact raw request body, deduplicates events, and activates a subscription only when a captured payment matches its stored order and price. Pending requests without an order may be canceled; once checkout exists, cancellation is blocked. Canceling a paid subscription stops access immediately, with no automatic refund. A payment captured after cancellation is recorded and audited but grants nothing. `POST .../subscriptions/:subscriptionId/renew` creates or reuses an order for the next period at the subscription's original price; the plan and product must still be active and at most one period can be paid ahead. Renewing early adds the period after the current one, and renewing after a lapse starts it at capture time; each period has its own entitlement grants and usage counters. `GET /api/v1/billing-accounts/:billingAccountId/payments` lists billing history, newest first. Refunds and free-plan activation are not implemented. Free plans are rejected when a subscription is requested rather than left pending.

For a Razorpay test-mode integration, set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in the ignored local `.env` using values from the Razorpay dashboard; never expose or commit the key secret. Configure the dashboard webhook URL as `<API_BASE_URL>/api/v1/payments/razorpay/webhook`, select `payment.captured`, and use the generated webhook secret as `RAZORPAY_WEBHOOK_SECRET`. The API can create orders when the key pair is configured; webhook processing additionally requires the webhook secret.

Platform admins create product-scoped feature definitions with paginated `GET` and `POST /api/v1/admin/products/:productId/features`, then inspect, assign, or remove plan mappings with `GET /api/v1/admin/products/:productId/plans/:planId/features` and `PUT` or `DELETE /api/v1/admin/products/:productId/plans/:planId/features/:featureId`. For limit features, a null value means unlimited; boolean features require a null limit. `GET /api/v1/billing-accounts/:billingAccountId/entitlements?productKey=:productKey` returns paginated effective features for the authenticated account. A captured payment snapshots the plan's feature mappings into subscription entitlements. Entitlements are returned only while both the subscription and entitlement billing periods are active. When an account has multiple active subscriptions for a product, boolean access is combined with OR and numeric limits use the highest available limit; unlimited wins over finite limits. Later plan mapping changes do not rewrite existing subscription snapshots.

Authenticated billing-account owners and organization admins can record integer usage with `POST /api/v1/billing-accounts/:billingAccountId/usage`, supplying `productKey`, `featureKey`, and a positive `quantity`, plus an `Idempotency-Key` header. `GET` on the same route with `productKey` and `featureKey` reports current-period usage, limit, and remaining units. Usage is accepted only for active `LIMIT` entitlements. Finite limits are enforced atomically; an increment exceeding the effective limit is rejected without recording it. Retries with the same key and request return the original usage record; reusing a key for different input is rejected. Counters follow the billing period of the winning entitlement; if several grants tie at the effective limit, the grant with the latest period end (then latest start) defines the counter window. Unlimited grants are metered but do not enforce a cap.

Platform admins register service clients to active product applications. Clients receive only explicitly assigned `entitlements:read`, `usage:read`, and/or `usage:write` scopes. Client credentials issue opaque bearer tokens that expire after 15 minutes; both client secrets and access tokens are stored as hashes. Service-token requests to entitlement and usage APIs are restricted to the product associated with the client's application. Clients can revoke their own tokens, while platform admins can revoke the entire client and all its tokens.

Sensitive actions are written to an audit log in the same transaction as the action: organization creation, member role changes and removal, invitation changes, subscription requests, cancellation and activation, checkout order creation, catalog, plan and feature changes, and service client registration and revocation. Entries hold identifiers and never secrets, tokens, or email addresses. Sign-in and password events handled by Better Auth, billing account creation, service token issue, and usage recording are not logged. Organization owners and admins read `GET /api/v1/organizations/:organizationId/audit-logs`; platform admins read `GET /api/v1/admin/audit-logs`, optionally filtered by `organizationId` or `action`. Both are cursor-paginated, newest first. There is no retention or purge policy yet.

Autopay uses Razorpay Subscriptions. `POST /api/v1/billing-accounts/:billingAccountId/subscriptions/:subscriptionId/autopay` creates a mandate and returns the public key ID and Razorpay subscription ID for Checkout; if time is already paid for, the first charge is deferred to the end of it. `DELETE` on the same path stops future charges without removing paid time. Canceling the subscription also stops the mandate, and fails with `502` if Razorpay cannot be reached. Access is granted only from signed webhooks: in the Razorpay dashboard select `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, and `subscription.completed` in addition to `payment.captured`. While autopay is on, access continues for three days past the period end; a failed charge marks the subscription `PAST_DUE`, and a successful retry continues from the old period end. Usage during grace counts against the period that ended. Manual renewal is refused while autopay is active and the subscription is not past due. This has been tested only against simulated Razorpay responses.

Access can also be given without payment. `POST /api/v1/billing-accounts/:billingAccountId/trials` with a `planId` starts a 14-day trial of that plan's features, with no card: one per product for each billing account, and not for an account that has already paid for the product. Limits apply per organization or personal account, so creating another organization allows another trial. Platform admins use `POST`, `GET`, and `DELETE .../:grantId` on `/api/v1/admin/billing-accounts/:billingAccountId/entitlements` to grant features of a product until a required expiry date, with a reason, and to revoke grants or trials. Grants combine with paid access using the rules above.

Signed-in users register app installations with `POST /api/v1/users/me/devices` (product and application keys, a client-generated `installationId`, and platform), list them, set a push token with `PUT .../devices/:deviceId/push-token`, and remove them with `DELETE`. Push tokens are never returned. A user may have 5 active devices per product; registering another returns `409 device_limit_reached`. Removing a device frees its slot, and that installation may register again if a slot is free. Removal stops new offline tokens (ones already issued stay valid until they expire) but does not end the user's session. `GET` and `PATCH /api/v1/users/me/notification-preferences` store email and push choices for billing, product updates, and marketing (off by default); nothing reads them to send messages yet.

Each product has a public configuration object: `GET /api/v1/products/:productKey/config`, replaced by platform admins with `PUT /api/v1/admin/products/:productId/config`. It must not hold secrets. `POST /api/v1/analytics/events` accepts up to 50 events per request from a signed-in user and stores no user identifier; property names that look like personal data and values containing `@` are rejected, which is a guard and not a guarantee. There is no read API or retention rule for events yet.

For offline use, `GET /api/v1/entitlements/offline-token?billingAccountId=&productKey=&deviceId=` returns an Ed25519-signed JWT listing the product's features, valid for 14 days, with an earlier `validUntil` per feature where access ends sooner. Apps verify it with the key from `GET /api/v1/entitlements/offline-key`, which they should ship with, and check `installationId`, `aud`, `exp`, and `validUntil`. Cancellation or revocation cannot reach an offline app until its token expires. Usage limits are listed but not metered offline. Set `OFFLINE_TOKEN_PRIVATE_KEY`, otherwise these routes return `503`.

Every organization member may check entitlements, view and record usage, and request offline tokens for the organization's billing account (`product.use`); they find its ID as `billingAccountId` on `GET /api/v1/organizations/:organizationId`. Billing details, payments, and subscriptions stay limited to owners and admins.

## Product boundary

CipherOcto Core provides shared platform capabilities for CipherOcto products:

- Identity and personal profiles
- Organizations, memberships, and invitations
- Authorization
- Product and application registration
- Billing accounts, subscriptions, and entitlements
- Service authentication and device registration
- Platform notifications, audit logging, analytics ingestion, and product configuration

Product-specific data remains in its product or OctoConnect. Core does not own WhatsApp conversations, Tally records, Shopify orders, restaurant orders, PDF documents, personal contact records, or offline map data.

## System shape

Start as a modular monolith. Keep module business logic behind module-owned services and interfaces; do not introduce microservices until a concrete operational or scaling need justifies them.

```text
apps/
  api/       Fastify HTTP API
  admin/     Platform administration UI
  portal/    Customer account and organization UI
packages/
  types/     Shared TypeScript contracts
  validation/ Shared Zod schemas
  api-client/ Typed client for the public API
  config/    Shared, non-secret configuration
  ui/        Shared React components
prisma/      PostgreSQL schema and migrations
```

The API is the server-side boundary for authentication, authorization, validation, and business operations. A module must not reach into another module's database internals; cross-module collaboration uses defined service interfaces.

## Technology direction

- TypeScript with strict compiler options
- pnpm workspaces
- Node.js and Fastify for the API
- React and Vite for the admin and portal
- PostgreSQL with Prisma
- Zod for request and configuration validation
- Better Auth for identity and sessions
- Redis and BullMQ when background work is needed
- Vitest for automated tests
- Docker for local and deployed infrastructure
- REST APIs with OpenAPI documentation

Do not add a technology or dependency without a concrete requirement.

## API conventions

Public product APIs use `/api/v1`. Keep health and operational endpoints separate from product contracts. Validate inputs at the boundary, authenticate before protected operations, authorize on the server, return consistent errors, and paginate list endpoints. Use idempotency for payment and purchase operations.

## Identity and tenant boundaries

A person is represented by a user identity and may act in a personal context or through an organization membership. A user may belong to multiple organizations with different permissions in each.

Organizations are tenant boundaries for organization-owned resources. Every protected organization operation must verify the authenticated user's membership and permission for the requested organization. Never treat a client-supplied organization ID, role, or entitlement as proof of access.

Subscriptions belong to billing accounts, not directly to users. A billing account can represent personal or organization ownership. See [database-design.md](./database-design.md) for the corresponding data model rules.

## Offline-capable products

OctoPDF and Octo Offline Maps must retain basic offline functionality without Core connectivity. They may use cached product configuration and securely cached entitlement data with controlled expiry; cloud sync and backup remain optional.

## Testing and delivery

Each module should have unit tests and, where applicable, API integration, validation, authorization, and database integration tests. Tests must cover tenant isolation and permission boundaries. A successful build alone does not mean a feature is complete.

Current API tests cover health, local email/password flows, organization creation and tenant isolation, paginated member listing, role and removal authorization, owner protections, invitation permissions and lifecycle, product/application catalog visibility and administration, profile validation and ownership, billing-account ownership, organization billing permissions, plan lifecycle and pricing safeguards, subscription authorization, idempotency, price snapshots, pending cancellation, usage-meter idempotency, authorization, period expiry, and concurrent limit enforcement, plus service-client scopes, product isolation, credential hashing, token expiry, and revocation. Production identity flows remain unimplemented.
