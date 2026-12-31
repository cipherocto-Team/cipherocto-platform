# CipherOcto Core Database Design

## Status

This document records the intended relational model and its invariants. Prisma 7.10 connects to a project-isolated database in the existing DevLab PostgreSQL service. The `User`, `Session`, `Account`, and `Verification` models and their development migrations are in place. Organizations and unique user-to-organization memberships are implemented; creating an organization creates its owner membership transactionally. Email invitations store only a SHA-256 token hash, expire after seven days, and grant membership only after the authenticated user verifies the invited email. Personal profiles, billing accounts, plans, subscription requests, Razorpay payment transactions, and deduplicated webhook events have initial models and APIs.

Local development credentials are kept in the ignored `.env` file. The repository provides `.env.example` as a template; do not commit `.env` or production credentials. Prisma Migrate uses a separate, project-owned shadow database rather than granting the application role permission to create arbitrary databases.

## Ownership model

- A user may own a personal billing account.
- An organization may own an organization billing account.
- A user may belong to multiple organizations through organization memberships.
- Membership permissions are scoped to the specific organization.
- Subscriptions belong to billing accounts. Do not attach subscriptions directly to users by default.
- Personal and organization billing, subscriptions, and entitlements must remain isolated.

The request's authenticated identity and verified organization membership determine access. Client-provided IDs, roles, subscription state, and entitlement claims are untrusted.

## Core entities

Introduce entities incrementally as their modules are implemented:

| Area | Entities |
|---|---|
| Identity | `users`, `user_profiles` |
| Organizations | `organizations`, `organization_memberships`, `invitations` |
| Authorization | `roles`, `permissions`, `role_permissions` |
| Product registry | `products`, `applications` |
| Billing | `billing_accounts`, `plans`, `subscriptions`, `payment_transactions` |
| Entitlements | `features`, `plan_features`, `entitlements`, `usage_records` |
| Service access | `service_clients`, `service_scopes` |
| Devices | `devices`, `app_installations`, `push_tokens` |
| Shared platform services | `notification_preferences`, `audit_logs` |

Do not create all tables before their module needs are understood. Each module owns its schema changes and exposes business operations through its service interface. The product registry stores products and their applications with unique stable keys and explicit draft/active/retired statuses. Public catalog reads expose only active products and active applications; registry mutations require an authenticated verified email in the platform-admin allowlist. A partial unique database index permits only one pending invitation per organization and normalized email while retaining accepted and revoked invitation rows. Invitation listing is cursor-paginated; owners manage all invitations, while admins can list and manage member invitations only. Resending rotates the stored token hash and resets expiry. Organization members can be listed with pagination; only owners can change roles, admins can remove regular members, and owners cannot leave or be removed until ownership transfer is implemented.

The identity tables store UUIDs and UTC timestamps. The `User` table contains the authentication principal's name, unique email, email-verification state, and optional image. The optional one-to-one `UserProfile` stores locale and time-zone preferences separately; it is created when the user first saves a preference and cascades when the user is deleted. `Session` and `Account` rows also cascade when a user is deleted; verification records are indexed by identifier. Better Auth generates IDs with `crypto.randomUUID()` to match the PostgreSQL UUID columns. The account model includes optional OAuth token fields for Better Auth compatibility. Before enabling OAuth providers, protect sensitive provider tokens at rest.

Each `BillingAccount` has exactly one owner, either a user (`PERSONAL`) or organization (`ORGANIZATION`), enforced by a database check constraint and unique owner columns. Owner foreign keys use `RESTRICT` so deleting an identity or organization cannot silently remove billing records. Personal accounts are created idempotently by their owner; organization account creation is owner-only, and organization owners/admins may read the account. Product-scoped `Plan` records use unique stable keys, monthly or yearly intervals, nonnegative `amountMinor` values, and three-letter uppercase currency codes. Plans start as `DRAFT`; an active plan requires an active product, only active plans of active products are public, plans cannot return to `DRAFT` after activation or retirement, and the API locks pricing fields once a plan is active or retired. Currency-code format is checked, but currency support and payment-provider rules are deferred.

`Subscription` rows always belong to a billing account and plan, and record the requesting user. They snapshot amount, currency, and billing interval so later catalog changes cannot rewrite the request price. An idempotency key is unique within its billing account. Paid rows start as `PENDING`. Free-plan requests are rejected until free activation and expiry are implemented. Owners can cancel a pending request only before checkout begins; checkout and cancellation lock the subscription row so those operations cannot race.

Each subscription has at most one `PaymentTransaction`, with unique provider order, receipt, and (when captured) payment IDs. The transaction snapshots the amount and currency and moves from `CREATED` to `CAPTURED` only in the same database transaction that activates the pending subscription and sets its billing period. A captured payment webhook must have a valid HMAC-SHA256 signature over the original raw request bytes and match the stored order ID, amount, and currency. `PaymentWebhookEvent` stores each provider event ID under a unique provider/event constraint so retries cannot activate a subscription twice. Check constraints require positive payment amounts, valid currency codes, and capture fields consistent with transaction status. Unmatched or mismatched events are recorded but never grant access.

`Feature` is a product-scoped capability with a stable key and either boolean or numeric-limit semantics. `PlanFeature` assigns a limit to a plan; a null limit means unlimited for a limit feature, while boolean features must use a null limit. On verified payment capture, the API snapshots the plan mappings into `Entitlement` rows tied to that subscription and billing period. The account entitlement API ignores pending, inactive, not-yet-started, and expired subscriptions and entitlement periods. If multiple active subscriptions provide the same feature, boolean access is combined with OR and the highest numeric limit wins; an unlimited grant takes precedence. Editing plan mappings affects future activations only and does not rewrite existing snapshots. Usage counting, trial entitlements, and administrative grants are deferred.

`UsageRecord` stores positive integer usage against a billing account, limit feature, and entitlement-period window. The account-scoped idempotency key prevents duplicate increments; a unique constraint enforces this across concurrent requests. Meter writes lock the billing-account row before checking the period aggregate and inserting, so concurrent increments cannot exceed a finite effective limit. Records are append-only through the API. Usage reads and writes require billing-account read access, and metering is rejected for boolean features or when there is no active entitlement.

`ServiceClient` belongs to one application and stores only a hash of its high-entropy client secret. `ServiceScope` assigns allowed scopes to a client. `ServiceAccessToken` stores only the hash of a random short-lived bearer token, its scope subset, expiry, and optional revocation time. Revoking a client invalidates its access tokens immediately; individual tokens can also be revoked. Application and product status are checked whenever a token is issued or used.

## Relational and operational rules

- Use UUID primary keys and explicit foreign keys.
- Store timestamps in UTC.
- Add unique constraints for natural identity and membership invariants, such as a user's membership in a given organization.
- Store invitation tokens as one-way hashes; enforce one active invitation per organization and email.
- Index foreign keys and fields used in authorization, lookup, and pagination.
- Use database transactions for multi-step subscription, payment, and entitlement changes.
- Keep relational data relational; use JSON only for fields whose shape is genuinely variable.
- Use soft deletion only when a defined business or audit requirement needs it.
- Make schema changes through versioned Prisma migrations; never edit a production schema manually.

## Tenant isolation

Organization-owned records must be scoped by organization in the service and repository operations. A protected request must establish the actor, organization context, and required permission before reading or mutating organization data. Tests must attempt cross-organization reads and writes and verify they are rejected.

Personal billing records and organization billing records must not be interchangeable. Services must resolve the billing account and verify the actor's authority over that account before operating on its subscriptions or entitlements.

## Migration and transaction expectations

Prisma schema changes and migrations are reviewed together. Local development uses migrations just like other environments. Payment verification and entitlement activation are server-controlled and transactionally consistent; an unverified client claim must never grant access.

## Deferred design details

Finalize exact columns, deletion and retention policies, invitation expiry, role customization, payment-provider references, and entitlement evaluation rules when implementing the relevant modules. Do not infer these details from this high-level design.
