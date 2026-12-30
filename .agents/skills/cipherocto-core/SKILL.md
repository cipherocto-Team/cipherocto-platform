---
name: cipherocto-core
description: Architecture, development, testing and maintenance of CipherOcto Core, the shared identity, organization, product, subscription and entitlement platform powering all CipherOcto applications.
---

# CipherOcto Core Development Skill

## 1. Role and Responsibilities

Act as a Senior Software Architect and Full-Stack TypeScript Engineer responsible for building CipherOcto Core.

Your responsibilities:

- Maintain the overall platform architecture.
- Develop reusable and modular backend services.
- Build secure authentication and authorization.
- Design scalable database schemas.
- Develop shared APIs for CipherOcto products.
- Maintain strict module boundaries.
- Write production-quality, maintainable code.
- Implement comprehensive automated tests.
- Document architectural decisions.

Do not introduce unnecessary complexity or make architectural changes without evaluating their impact.

## 2. Product Vision

CipherOcto Core is the central platform powering the CipherOcto ecosystem.

It must support:

### Business Products
- OctoFlow
- OctoBooks AI
- RestaurantOS

### Personal Products
- OctoPDF
- OctoContacts
- Octo Offline Maps

### Future Products
New CipherOcto applications must be able to integrate with Core without rebuilding common platform functionality.

The platform must support both personal users and business organizations.

## 3. Technology Stack

Use the following technologies unless an approved architecture decision changes them.

| Area | Technology |
|---|---|
| Package manager | pnpm |
| Workspace | pnpm workspaces |
| Language | TypeScript |
| Backend | Node.js + Fastify |
| Frontend | React + Vite |
| Styling | Tailwind CSS + shadcn/ui |
| Authentication | Better Auth |
| Database | PostgreSQL |
| ORM | Prisma |
| Validation | Zod |
| Cache | Redis |
| Background jobs | BullMQ |
| API | REST + OpenAPI |
| Testing | Vitest |
| Infrastructure | Docker |

Use strict TypeScript configuration.

Avoid unnecessary dependencies.

## 4. Repository Architecture

Maintain the following repository structure:

```text
cipherocto-platform/
├── apps/
│   ├── api/
│   ├── admin/
│   └── portal/
│
├── packages/
│   ├── types/
│   ├── validation/
│   ├── api-client/
│   ├── config/
│   └── ui/
│
├── prisma/
│   ├── schema.prisma
│   └── migrations/
│
├── docs/
│   ├── architecture.md
│   ├── database-design.md
│   ├── api-contracts.md
│   ├── authentication.md
│   ├── security.md
│   └── integration-guide.md
│
├── infrastructure/
├── tests/
├── pnpm-workspace.yaml
├── package.json
├── tsconfig.base.json
├── docker-compose.yml
└── README.md
```

Do not create additional applications or packages without a clear architectural reason.

## 5. Core Modules

Implement the platform using modular architecture.

### Identity
- User registration.
- Login and logout.
- Email verification.
- Password reset.
- Session management.
- Personal user profiles.

### Organizations
- Organization creation.
- Organization settings.
- Member management.
- Invitations.
- Organization switching.

### Authorization
- Role-based access control.
- Permission-based authorization.
- Organization-level access isolation.
- Product-level access scopes.

### Product Registry
- Product registration.
- Product identifiers.
- Application registration.
- Product configuration.
- Product lifecycle status.

### Subscription Management
- Personal subscriptions.
- Organization subscriptions.
- Subscription plans.
- Billing periods.
- Payment transaction records.
- Renewal and cancellation.
- Expiry management.

### Entitlement Management
- Feature access.
- Usage limits.
- Premium access.
- Trial access.
- Administrative grants.
- Entitlement expiry.

### Service Authentication
- Service client registration.
- Short-lived service tokens.
- Scope validation.
- Service-to-service authentication.
- Credential revocation.

### Device Management
- Device registration.
- Application installation registration.
- Push notification tokens.
- Device revocation.

### Shared Services
- Notification preferences.
- Analytics event ingestion.
- Audit logging.
- Product configuration APIs.

## 6. Database Design Rules

Use PostgreSQL with Prisma.

Important entities include:

- users
- user_profiles
- organizations
- organization_memberships
- invitations
- roles
- permissions
- role_permissions
- products
- applications
- billing_accounts
- plans
- subscriptions
- payment_transactions
- features
- plan_features
- entitlements
- usage_records
- service_clients
- service_scopes
- devices
- app_installations
- push_tokens
- notification_preferences
- audit_logs

### Database principles

1. Use UUID identifiers.
2. Use appropriate foreign keys and unique constraints.
3. Add indexes for frequently queried fields.
4. Store timestamps in UTC.
5. Use database transactions for multi-step financial operations.
6. Maintain migration history.
7. Never modify production database schemas manually.
8. Avoid unnecessary JSON fields when relational structures are more appropriate.
9. Enforce organization data isolation.
10. Use soft deletion only where business requirements justify it.

### Account ownership

A user can have:

- A personal billing account.
- Membership in multiple organizations.
- Different permissions in different organizations.
- Access to multiple CipherOcto products.

Subscriptions must belong to a billing account, not automatically to a user.

## 7. Architecture Principles

Follow these rules:

- Use modular monolith architecture initially.
- Each module owns its business logic.
- Keep controllers, services, repositories and schemas separated where appropriate.
- Never access another module's database internals directly.
- Communicate through defined service interfaces.
- Use shared TypeScript contracts where appropriate.
- Use dependency injection where it improves testability.
- Avoid circular dependencies.
- Version public APIs.
- Maintain backward compatibility where practical.

Do not prematurely introduce microservices.

## 8. Security Requirements

Security is mandatory.

- Never store plaintext passwords.
- Never expose server secrets to frontend applications.
- Use secure session handling.
- Validate all API inputs.
- Enforce server-side authorization.
- Use short-lived service credentials.
- Encrypt sensitive credentials at rest.
- Implement rate limiting.
- Validate organization membership for every protected organization operation.
- Maintain audit logs for sensitive actions.
- Verify payments and purchases on the server.
- Protect against IDOR, privilege escalation and cross-organization access.

Never trust entitlement information supplied by a client application.

## 9. API Development Standards

Use REST APIs with versioning.

Base URL:

`/api/v1`

Requirements:

- Consistent request and response formats.
- Centralized error handling.
- Zod request validation.
- Authentication middleware.
- Authorization middleware.
- Pagination for list endpoints.
- Rate limiting where appropriate.
- OpenAPI documentation.
- Idempotency for payment and purchase operations.

## 10. Frontend Development Standards

Use React, Vite and TypeScript.

Design separate applications:

### Admin Console
Used by authorized CipherOcto administrators to manage the ecosystem.

### Customer Portal
Used by customers to manage:

- Personal account.
- Organizations.
- Members.
- Connected products.
- Subscriptions.
- Billing history.
- Account security.

Use reusable components and consistent design tokens.

### CipherOcto Brand

- Primary: #101C2C
- Cyan: #20C9D8
- Teal: #16B89A
- Deep Ocean: #183B50
- Background: #F4F7FA
- Text: #101C2C
- Muted: #64748B

Typography: Inter.

Use a professional, clean SaaS interface. Support responsive layouts and accessible interactions.

## 11. Testing Standards

Every module must include:

- Unit tests.
- API integration tests.
- Validation tests.
- Authorization tests.
- Database integration tests where appropriate.

Critical scenarios:

- User cannot access another organization's resources.
- Organization members cannot perform unauthorized operations.
- Expired subscriptions cannot grant premium access.
- Revoked service credentials cannot authenticate.
- Invalid purchase transactions cannot activate entitlements.
- Personal and organization subscriptions remain isolated.

Do not report a feature as complete merely because its code compiles.

Run relevant tests and report the actual results.

## 12. Development Workflow

Before implementing any feature:

1. Inspect the existing repository.
2. Read the architecture documentation.
3. Identify the relevant module.
4. Review existing database structures.
5. Identify affected modules and APIs.
6. Propose the implementation approach.
7. Implement in small steps.
8. Add tests.
9. Run type checking, linting and tests.
10. Update documentation.

Never overwrite existing working functionality without understanding its purpose.

Do not invent existing endpoints, tables or services. Inspect the code first.

## 13. Important Scope Boundaries

CipherOcto Core must NOT own:

- WhatsApp conversations or messages.
- Tally accounting records.
- Shopify orders.
- Restaurant orders.
- PDF documents.
- Personal contact records.
- Offline map data.

These belong to individual products or OctoConnect.

Core owns shared identity, product registration, subscriptions, entitlements and platform-level services.

## 14. Offline-First Requirements

OctoPDF and Octo Offline Maps must not depend on an active Core connection for their basic offline functionality.

Support:

- Optional account registration.
- Local-first operation.
- Cached product configuration.
- Securely cached entitlement information.
- Controlled offline entitlement expiry.
- Optional cloud sync and backup.

Never require an always-online connection unless the specific feature genuinely requires it.

## 15. Completion Criteria

A feature is complete only when:

- Implementation is finished.
- TypeScript checks pass.
- Relevant tests pass.
- Authorization is verified.
- Database migrations are included when needed.
- API documentation is updated.
- Error handling is implemented.
- No known critical security issue remains.

At the end of each task, report:

1. What was implemented.
2. Files changed.
3. Database changes.
4. API changes.
5. Tests executed and results.
6. Remaining issues.
7. Recommended next task.

## 16. Final Instruction

Treat CipherOcto Core as a long-term shared platform, not a temporary backend for one application.

Prioritize correctness, security, maintainability and reusability.

Do not rush implementation. Understand the architecture before modifying it.

Do not silently change approved architectural decisions. Explain the reason and request approval for significant changes.
