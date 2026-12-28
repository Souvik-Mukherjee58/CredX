# Multi-tenancy

This document specifies how CredX keeps many lenders' data separate in one shared system, across every store and channel, and how that isolation is tested.

- **Part of:** the [security architecture](11-security-architecture.md). Derived from blueprint sections 7 and 10 and ADR-002 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:** [07 Database architecture](07-database-architecture.md), [Authorization](authorization.md), [Threat model](../security/threat-model.md).
- **Requirements:** FR-ORG-01, FR-ORG-03, NFR-SEC-01.

## Model

- **Shared everything:** CredX uses one shared database and one schema, with `organization_id` on every tenant row (ADR-002).
- **Why:**
  - one migration path;
  - efficient for many small and mid-size tenants;
  - simple connection pooling;
  - one backup and restore procedure.
- **Rejected alternatives:**
  - **Schema per tenant:** migrations multiply by tenant count; pooling and search-path handling are error-prone.
  - **Database per tenant:** operational cost per tenant; hard to run analytics and cross-tenant platform operations.
  - **A dedicated tier for very large tenants** is evaluated at Staff level (ADR-002 consequences).
- **Accepted costs:**
  - Noisy neighbours, controlled below.
  - Per-tenant restore is harder: it is a logical export, not a database restore.
  - Isolation depends on discipline, which is why it has four layers.

## Four isolation layers

| Layer | Mechanism | Failure it catches | Level |
|---|---|---|---|
| 1. Token | The tenant comes only from the verified JWT `org` claim. A request field named `organizationId` is rejected by strict validation (400). | A client trying to choose another tenant, or mass assignment of the tenant field | SDE-1 |
| 2. Repository | Every tenant repository method reads `orgId` from the AsyncLocalStorage context and adds `WHERE organization_id = :orgId`. A missing context throws before any query runs. A unit test scans repositories for unscoped queries. | A developer forgetting a tenant filter in a service | SDE-1 |
| 3. Database | Composite unique `(organization_id, id)` and composite foreign keys make cross-tenant links impossible. Row-level security, enabled and forced on every tenant table, keyed on the transaction-local `app.org_id`, blocks reads and writes of other tenants' rows even if a query forgets the filter ([RLS](07-database-architecture.md)). | A repository bug that slips through review; cross-tenant references through a forged id | SDE-1 (keys), SDE-2 (RLS) |
| 4. Test | The isolation suite runs on every CI build (NFR-SEC-01). | A regression in any of the above | SDE-1 |

**Cross-tenant side effects through global users (CX-A.R07, closes PA-F-27):**
- **Rule:** an action authorized in one organization never inserts, updates or deletes rows that belong to another organization, including rows reached through a global user.
- **Example:** deactivating a member of organization O revokes only that member's refresh tokens with `organization_id = O` (reason `USER_DEACTIVATED`). Their sessions in other organizations and their `users` row are unchanged.
- **Access tokens:** already issued for O, they stop working at the next request, because `tenantContext` rejects an ended session (401 TOKEN_EXPIRED).
- **Global user state a tenant-scoped action may change by design:** `users.failed_login_count`, `first_failed_login_at`, `locked_until` and `last_login_at`. These are changed through a wrong password at invitation acceptance, which counts toward lockout (FR-IAM-04).
- **User-level actions, not tenant-scoped:**
  - logout-all (FR-IAM-06), where the user acts on all their own sessions;
  - password change, where the user ends all their own sessions but the one in use;
  - password reset (FR-IAM-10), with a link an operator created; no organization can start one.

  These are taken by the user on themselves, not authorized by one organization over another member, so the rule does not apply to them. Under RLS (SDE-2) they go through the reviewed `revoke_user_sessions` function in 07 "Row Level Security plan" item 7 (PA-F-34).
- **Session at invitation acceptance (PA-F-32):** accepting an invitation that issues a session also writes `users.last_login_at` and resets the three lockout columns, like a login. These are the user's own sign-in state; no other organization's rows change.

## Isolation across stores and channels

| Store or channel | Rule | Level |
|---|---|---|
| PostgreSQL | As in the layers above. Actor columns reference `memberships (organization_id, user_id)`, proving the actor belongs to the tenant. | SDE-1 |
| MongoDB | Repositories inject `organizationId` into every filter and insert, and refuse to run without it. GridFS file metadata carries `organizationId`, and file reads check that it matches the Postgres row's tenant. | SDE-1 |
| Redis | Every tenant key contains the orgId: `lock:idem:{orgId}:...`, `conc:{queue}:{orgId}`. Global keys (`rl:{route}:{ip}`) hold no tenant data. | SDE-1 |
| BullMQ jobs | Job data must contain `orgId`; the producer helper refuses to enqueue without it. The processor restores the AsyncLocalStorage tenant context (and RLS `SET LOCAL`) from it before calling any service. Job data holds ids, never PII. | SDE-2 |
| Kafka | `organizationId` is in every envelope and in the message headers ([10 Event architecture](10-event-architecture.md)). Consumers open the tenant context from it, and reject an event whose aggregate does not exist in that tenant. | SDE-3 |
| Logs | Every log line carries `orgId` from the context, never borrower PII. Log access is restricted to operators. | SDE-1 |
| Files | GridFS metadata `organizationId`; content is served only through `GET /documents/{id}/content`, which goes through repository scoping. | SDE-1 |
| Exports and reports | Generated from tenant-scoped queries only. Files are stored with `organizationId`, linked from `report_jobs`, and downloaded through an expiring, authorized endpoint. | SDE-2 |
| Caches | Cached values are keyed by tenant. The immutable policy cache is keyed by policyVersionId, which belongs to one tenant, and is read only after a tenant-scoped lookup. | SDE-1 |

## Isolation test suite (NFR-SEC-01)

**Fixture:** two tenants, A and B, each with one user per system role and one of every resource (borrower, product, application, document, and later consent, profile, case and loan).

1. **Endpoint sweep:**
   - **Which endpoints:** every tenant-scoped endpoint in the [endpoint catalogue](08-api-architecture.md) for the current level. The suite reads the route table so a new route cannot be missed.
   - **What is tried:** a user of tenant B attempts read, list, update, delete and every action on tenant A's resource ids.
   - **Expected:** `404 NOT_FOUND` for single resources. Lists contain none of A's rows.
   - **Side effects:** none. A's rows, versions and audit events are unchanged, checked by a checksum before and after.
2. **Body injection:** a B user sends A's ids inside request bodies (for example `borrowerId` when creating an application). Expected: 404, and no row created.
3. **Tenant field injection:** any body containing `organizationId` returns 400.
4. **Repository tests:** each tenant repository method called with tenant A's context and B's ids returns nothing; called without a context, it throws.
5. **Mongo tests:** the extraction, analysis and GridFS repositories return nothing for the other tenant's documentId.
6. **RLS test (SDE-2):**
   - A deliberately unscoped `SELECT * FROM borrowers` run as the app role with `app.org_id` set to A returns only A's rows.
   - With no `app.org_id`, it returns no rows.
   - A single-connection pool used by A then B leaks nothing.
7. **Cross-tenant side effects (CX-A.R07):** a user with memberships in tenants A and B holds a session in each. An ORG_OWNER of A deactivates them in A. Their B session still refreshes. Their A refresh tokens are revoked with `USER_DEACTIVATED`, B's refresh_tokens rows and B's audit chain are unchanged, and A's audit chain has the `user.deactivated` event.
8. **Job and event tests (SDE-2 and SDE-3):** a job or event whose orgId does not match the aggregate's tenant is rejected and sent to failed-jobs or the DLQ.

## Tenant lifecycle

| Stage | What happens | Requirement |
|---|---|---|
| Registration | Organization, first ORG_OWNER, wrapped data-encryption key and audit chain head created in one transaction | FR-IAM-01 |
| Active | Normal operation | |
| Suspension | `organizations.status = SUSPENDED`. Login returns 401; existing access tokens get 401 at tenantContext; refresh tokens are revoked (ORG_SUSPENDED). The tenant's jobs are paused: processors check status and move jobs to delayed. LMS events are rejected with 403 and the LMS retries later. Data is unchanged. Reactivation reverses this. | FR-ORG-03 |
| Offboarding | Status OFFBOARDING. A tenant export (CSV and documents) is produced for the lender. After confirmation, status becomes OFFBOARDED, and a retention-driven purge deletes raw documents and derived data on the [retention schedule](../security/privacy-and-consent.md); decision and audit records are kept as the schedule requires. The data-encryption key is destroyed when the last encrypted row is purged, which makes any copy left in backups unreadable. | FR-ORG-03, NFR-PRIV-01 |
| Noisy-neighbour controls | Rate limits per user and per IP; per-tenant job concurrency guard ([Data processing architecture](data-processing-architecture.md)); page and size limits on uploads; Kafka partitioning by aggregate, never tenant | NFR-PERF-01, NFR-REL-02 |

## Related ADRs

- [ADR-0002](../adr/0002-shared-schema-multi-tenancy.md): Shared-schema multi-tenancy
- [ADR-0012](../adr/0012-knex-query-builder-no-orm.md): knex query builder, no ORM
