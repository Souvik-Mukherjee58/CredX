# 08 API architecture (A8)

This document defines the CredX REST API: conventions, the request pipeline, the error model, pagination, idempotency, concurrency, versioning, rate limits, the endpoint catalogue and the internal Node-to-Python API.

- **Source:** derived from blueprint section 8 in the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Machine-readable draft:** every SDE-1 endpoint is in [docs/api/openapi.v1.json](../api/openapi.v1.json) (OpenAPI 3.1).
- **Related documents:** [05 System architecture](05-system-architecture.md), [06 Domain model](06-domain-model.md), [07 Database architecture](07-database-architecture.md), [03 Roles and workflows](../product/03-roles-and-workflows.md).

## Conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1`. Health endpoints sit outside it (see Health endpoints). |
| Resources | kebab-case plural nouns: `/loan-applications`, `/loan-products`. The current organization is the singleton `/organizations/current`. |
| JSON | camelCase property names; UTF-8; `Content-Type: application/json` except multipart uploads and file downloads. |
| State changes | `POST /resource/{id}/actions/{verb}`, never a PATCH of `status`, so each transition is explicit, permissioned and audited. |
| Dates | Instants are ISO 8601 UTC with `Z` (`2026-12-08T10:15:00Z`); business dates are `YYYY-MM-DD` in the organization's time zone. |
| Money | `{ "amountMinor": "50000000", "currency": "INR" }`. amountMinor is always a string ([Financial data architecture](financial-data-architecture.md)). |
| Rates | Decimal string with 6 places: `"0.145000"`. |
| Ids | UUIDv7 strings. |
| PII | PAN and phone are masked in responses (for example `"panMasked": "XXXXXX234F"`) unless the caller has pii:read (NFR-SEC-04). Unmasked values appear in separate fields (`pan`, `phone`) only when `?unmask=true` is sent by a pii:read holder. Each such read writes a pii.unmasked audit event. |
| Tenant | Taken only from the access token. A request field named `organizationId` returns 400 VALIDATION_FAILED. |
| Path parameters | The catalogue and OpenAPI use `{id}`. Express routes use `:id`. They mean the same. |

## Middleware pipeline

The order is fixed. Each step's failure short-circuits to the error handler.

| # | Step | Responsibility | Failure |
|---|---|---|---|
| 1 | `requestId` | Accept a valid inbound `X-Request-Id` (UUID) or generate a UUIDv7; echo it in the response header and in `meta.requestId` | Invalid inbound value is replaced, never rejected |
| 2 | `helmet`, CORS, body limits | Security headers; CORS allow-list from config; JSON body at most 1 MB (uploads: own route, at most 20 MB) | Oversized JSON: 413 PAYLOAD_TOO_LARGE. Oversized upload: 400 VALIDATION_FAILED (FR-DOC-01). Disallowed origin: no CORS headers. |
| 3 | `httpLogger` | pino-http structured log with requestId, method, sanitized URL, status and duration. **Request and response bodies are never logged.** Redaction paths in [Privacy and consent](../security/privacy-and-consent.md) cover headers and any object logged by code | None |
| 4 | `rateLimitIp` | Redis-backed, IP-keyed limit, applied only to the public auth routes (register-organization, login, refresh, invitations/accept, password reset, MFA challenge), before any authentication work (see Rate limits) | 429 RATE_LIMITED with `Retry-After` |
| 5 | `authenticate` | Verify the access JWT (HS256 at SDE-1); attach `req.auth = { userId, orgId, sessionId, roleVersion, jti }` | 401 UNAUTHENTICATED (missing or invalid), 401 TOKEN_EXPIRED (also for a token without a session) |
| 6 | `rateLimitUser` | Redis-backed, user-keyed limits for authenticated routes, keyed by `req.auth.userId`, so it must run after `authenticate`. Upload routes use their own lower limit. The LMS route is keyed by integration key after signature verification (SDE-2) | 429 RATE_LIMITED with `Retry-After` |
| 7 | `tenantContext` | Check in one database round trip, never cached, that the session, membership and organization are alive (`credx_live_session`); compare the token `rv` with the membership role_version; open the AsyncLocalStorage context `{ orgId, userId, requestId }` read by repositories and the logger | Ended session, deactivated membership or suspended organization: 401 TOKEN_EXPIRED; the client refreshes once, is refused, and shows the login page. Token rv older than role_version: 401 TOKEN_EXPIRED, and the client refreshes (FR-IAM-11). |
| 8 | `authorize('<permission>')` | Check the route's permission against the permission set loaded at step 7 in one round trip (`credx_live_session`) | 403 FORBIDDEN (FR-IAM-07) |
| 9 | `validate({ params, query, body })` | Zod parse with `.strict()`; unknown keys rejected; schemas from `packages/contracts` | 400 VALIDATION_FAILED with details per field |
| 10 | `idempotency` (SDE-2) | On financial and state-changing POSTs: lock `lock:idem:{orgId}:{key}`; replay a stored response | 409 IDEMPOTENCY_KEY_REUSED (different request hash); 409 CONFLICT (same key still in flight) |
| 11 | Controller, service, repository, model | Business work in one transaction with its audit event | Domain errors mapped by step 12 |
| 12 | `errorHandler` | Map domain errors to HTTP codes and the error envelope; log 5xx with requestId; never leak stack traces, SQL or PII | 500 INTERNAL_ERROR (generic message) |

**Public routes and cookie routes:**
- **Public routes** (register-organization, login, refresh, accept invitation, and from SDE-2 password reset and MFA challenge) skip steps 5 to 8 and are limited by step 4 instead.
- **Rate-limit order (CX-A.R03, refines blueprint section 8):** the blueprint lists one rate-limit step before `authenticate`, but its per-user limit needs the authenticated user id. The limit is therefore split into an IP-keyed step before authentication (step 4) and a user-keyed step after it (step 6).
- **Refresh and logout** also require the refresh cookie and an `X-CSRF` header. Without it they return 403 FORBIDDEN.

## Layer responsibilities

| Layer | Does | Must not |
|---|---|---|
| Route | Path, method, middleware chain (`authorize`, `validate`) | Contain logic |
| Controller | Read the validated input, call one service method, shape the HTTP response (status, envelope, ETag) | Touch the database or hold business rules |
| Service | Business rules, transactions, orchestration, audit writes, state-machine checks | Know about `req`, `res` or HTTP codes |
| Repository | SQL (knex) or Mongo queries, tenant scoping from context, row-to-model mapping | Contain business rules |
| Model | Domain shape, invariants, value-object conversion (Money, Rate, BusinessDate) | Perform I/O |

## Response envelope and error model

**Single resource:**

```json
{ "data": { "id": "0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a11", "amount": { "amountMinor": "50000000", "currency": "INR" } },
  "meta": { "requestId": "0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a12" } }
```

**List:**

```json
{ "data": [], "meta": { "requestId": "0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a12", "nextCursor": null, "limit": 25 } }
```

**Error:**

```json
{ "error": { "code": "INVALID_STATE_TRANSITION", "message": "Application is SUBMITTED; only DRAFT can be edited.",
  "details": [], "requestId": "0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a12" } }
```

`details` lists `{ "path": "amount.amountMinor", "message": "..." }` for validation errors. Messages never contain PII or internal identifiers beyond the requested resource id.

| HTTP | Code | When |
|---|---|---|
| 400 | VALIDATION_FAILED | Zod validation failure, unknown field, malformed cursor, upload type or size invalid |
| 401 | UNAUTHENTICATED | Missing or invalid credentials or token, locked account, deactivated membership, bad LMS signature |
| 401 | TOKEN_EXPIRED | Expired access token, or its session has ended; the client should refresh once |
| 403 | FORBIDDEN | Authenticated in the tenant but lacking the permission; missing X-CSRF |
| 404 | NOT_FOUND | Resource does not exist **or belongs to another tenant** (never 403, so existence is not revealed; NFR-SEC-01) |
| 409 | CONFLICT | Concurrent claim, idempotency key in flight, other conflicts |
| 409 | INVALID_STATE_TRANSITION | Action not allowed from the current state (FR-APP-02) |
| 409 | VERSION_MISMATCH | If-Match does not equal the current version (FR-APP-04) |
| 409 | DUPLICATE | Unique business key already exists (PAN, document hash, product code, email, slug) |
| 409 | IDEMPOTENCY_KEY_REUSED | Same Idempotency-Key with a different request body (added CX-A.03; NFR-FIN-03) |
| 412 | PRECONDITION_FAILED | If-Match missing on a request that requires it |
| 413 | PAYLOAD_TOO_LARGE | JSON body over 1 MB (added CX-A.03) |
| 422 | BUSINESS_RULE_VIOLATION | Valid request that breaks a business rule (amount outside product bounds, consent missing, last owner, currency locked) |
| 429 | RATE_LIMITED | Rate limit exceeded; `Retry-After` header set |
| 500 | INTERNAL_ERROR | Unexpected failure; logged with requestId; generic message |
| 503 | SERVICE_UNAVAILABLE | `/readyz` when a dependency is down (added CX-A.03); since 2026-12-15 also any route while PostgreSQL is unreachable or a database time limit ends the request ([ADR-0022](../adr/0022-database-time-limits.md)), and public auth routes or Idempotency-Key requests while Redis is unreachable, and uploads or downloads beyond the number one process handles at once, with `Retry-After: 5` ([ADR-0021](../adr/0021-store-outages-return-503.md), Proposed) |

## Pagination, filtering and sorting

- **Cursor pagination only**, on `(created_at, id)`.
  - **Request:** `?limit=25&cursor=<opaque>`. The limit defaults to 25, minimum 1, maximum 100. The cursor is an opaque base64url string encoding the last `(createdAt, id)` and the sort direction.
  - **Response:** `meta.nextCursor` is null on the last page. Offset parameters are rejected with 400 VALIDATION_FAILED (FR-BOR-03).
- **Filtering:** exact-match query parameters named after fields, for example `?status=DRAFT` or `?borrowerId=...`. Several values of one field are comma-separated (`?status=DRAFT,SUBMITTED`). Text search uses `q` with documented semantics per resource; borrowers support name prefix on `GET /borrowers`. Exact PAN and phone lookups use `POST /borrowers/search` with the values in the body, so PII never appears in URLs or access logs (CX-A.05).
- **Sorting:** `sort=createdAt` or `sort=-createdAt` (default `-createdAt`). Other sort keys are added only with a matching index and a cursor that encodes them.
- **Unknown query parameters** return 400 VALIDATION_FAILED.

## Idempotency and concurrency

**Idempotency-Key (SDE-2, NFR-FIN-03):**
- **Where:** accepted on every financial or state-changing POST, and required on LMS integration events. Optional everywhere else, underwriting decisions included: there `If-Match` already stops a second effect, and the key only lets the client read the first answer again. The web app always sends it. The OpenAPI document names the header on exactly the routes that honour it, which a contract test checks.
- **Not on:** invitations (`POST /auth/invitations`, `POST /users`), whose answer holds a one-time secret that must not be stored for 24 hours, and where a repeat replaces the pending invitation; document upload, where a repeat of the same file is 409 CONFLICT by its checksum; the auth routes.
- **Scope:** (organization, key). Keys are client-generated UUIDs.
- **Storage:** `idempotency_keys` holds the request hash (method, path and canonical body), the response status and the response body for 24 hours. The lookup is one statement outside the business transaction (`credx_idempotency_record`); the function runs with the caller's rights, so row-level security applies.
- **Same key, same hash, completed:** the stored response is returned with header `Idempotent-Replayed: true`, and no side effects run.
- **Same key, different hash:** 409 IDEMPOTENCY_KEY_REUSED.
- **Same key still in flight** (Redis lock `lock:idem:{orgId}:{key}`, held until the handler is done, also when the client has gone, 30 seconds at most): the request waits up to 5 seconds for the first one's answer and replays it, runs itself if the first one failed, and otherwise gets 409 CONFLICT, and the client retries later.
- **At SDE-1** the header was accepted and ignored. **Built on 2026-12-15** (quality run 2.1) for POST /borrowers, /loan-products, /loan-applications and the application actions: `apps/api/src/http/idempotency.js`, `apps/api/src/platform/idempotency.js`; tests in `apps/api/tests/integration/idempotency.test.js`, including a ten-request race.

**Optimistic concurrency (FR-APP-04):**
- **ETag:** every versioned resource returns `ETag: "<version>"`.
- **If-Match:** every PATCH and every `actions/{verb}` on a versioned resource requires `If-Match: "<version>"`.
  - Missing returns 412 PRECONDITION_FAILED.
  - Stale returns 409 VERSION_MISMATCH.
  - On success the version increments, and the response carries the new ETag.

## Versioning and deprecation

- **Within v1, changes are additive only:** new endpoints, new optional fields, new enum values documented as possible.
- **Clients must ignore unknown fields.**
- **Breaking changes need `/api/v2`.** The removed or changed v1 behaviour then carries:
  - a `Deprecation` header naming the date;
  - a `Sunset` header;
  - a link to the migration note.
- **Overlap:** v1 and v2 run side by side for at least 90 days.
- **Error codes** are part of the contract; renaming one is a breaking change.

## Rate limits

| Route group | Limit | Key | Pipeline step | Source |
|---|---|---|---|---|
| Auth (register-organization, login, refresh, accept invitation, password reset, MFA challenge) | 10 requests per minute | Client IP | 4 (`rateLimitIp`, before authentication) | Blueprint section 8 (password reset and MFA added CX-A.05) |
| All other authenticated routes | 300 requests per minute | User id | 6 (`rateLimitUser`, after authentication) | Blueprint section 8 |
| Password change | 10 requests per minute | User id | 6 | Same strictness as login |
| Document upload | 20 requests per minute (proposed; tune at SDE-3) | User id | 6 | Added CX-A.03 |
| LMS integration events (SDE-2) | 600 requests per minute (proposed; tune at SDE-3) | Integration key | 6 (after signature verification) | Added CX-A.03 |

**Client IP:** the API reads the client IP through Express `trust proxy`, set to the number of proxy hops in front of it (`TRUST_PROXY_HOPS`, see the [configuration catalogue](12-deployment-architecture.md)), so the ingress address is never used as the key.

**Tests implied (SDE-1):** rate-limit order tests, tagged `FR-IAM-04` for the auth routes and citing SC-28 and T-29 for the per-user limit (retagged CX-A.R06): after authentication, the 301st request in a minute from one user returns 429, keyed by user id even when the IP changes; the 11th login per minute from one IP returns 429 before any password is verified.

The proposed values are targets, not measurements. They are confirmed with SDE-3 load tests.

## Endpoint catalogue

**Reading the catalogue:**
- **Levels:** rows marked SDE-1 are in [openapi.v1.json](../api/openapi.v1.json), and the CX-A.03 path-coverage check compares the two.
- **Permissions:** names follow the [permission matrix](../product/03-roles-and-workflows.md). `applications:create` vs `applications:write` is still open under OD-10; this catalogue uses `applications:write`.

| Method | Path | Permission | Level | FR IDs | Notes |
|---|---|---|---|---|---|
| POST | /auth/register-organization | public, rate-limited | SDE-1 | FR-IAM-01, FR-ORG-02 | Creates organization, user and ORG_OWNER membership in one transaction |
| POST | /auth/login | public, rate-limited | SDE-1 | FR-IAM-02, FR-IAM-04 | Optional `organizationSlug` when the user has more than one organization (OD-13) |
| POST | /auth/refresh | refresh cookie and X-CSRF | SDE-1 | FR-IAM-02, FR-IAM-03 | Rotates the refresh token |
| POST | /auth/logout | bearer, refresh cookie and X-CSRF | SDE-1 | FR-IAM-06 | |
| POST | /auth/logout-all | session | SDE-1 | FR-IAM-06 | |
| POST | /auth/password | session, refresh cookie and X-CSRF | SDE-2 | FR-IAM-04, FR-IAM-06, NFR-SEC-03 | Current password required; ends every other session of the user |
| POST | /auth/invitations | users:invite | SDE-1 | FR-IAM-05, FR-IAM-12 | At SDE-1 the response carries the acceptance link once (OD-15); grant table applies, including re-invitation (403) |
| POST | /auth/invitations/accept | public, rate-limited | SDE-1 | FR-IAM-05 | Token in the body, not the path, so it never reaches access logs (changed CX-A.05 from the blueprint path `/auth/invitations/:token/accept`) |
| GET | /organizations/current | org:read | SDE-1 | FR-ORG-02 | |
| PATCH | /organizations/current | org:update | SDE-1 | FR-ORG-02, NFR-FIN-05 | If-Match required |
| GET | /users | users:read | SDE-1 | FR-IAM-07 | Members of the current organization |
| POST | /users | users:manage | SDE-1 | FR-IAM-05, FR-IAM-12 | Overlaps invitations (OD-14); draft behaviour: creates an invitation and returns 202; the system-role grant table applies (403) |
| PATCH | /users/{id}/role | users:manage | SDE-1 | FR-IAM-07, FR-IAM-12, FR-ORG-05 | Bumps role_version; grant table for the current and the new role (403); self change 422 |
| POST | /users/{id}/deactivate | users:manage | SDE-1 | FR-ORG-05, FR-IAM-06, FR-IAM-12 | Revokes the member's refresh tokens in this organization only (CX-A.R07); grant table for the member's current role (403); self deactivation 422 |
| POST | /users/{id}/reactivate | users:manage | SDE-1 | FR-IAM-11, FR-IAM-12 | Restores a DEACTIVATED membership with its current role (PA-F-29); grant table for that role (403); self 422; ACTIVE member 409 INVALID_STATE_TRANSITION; bumps role_version; restores no session |
| GET | /borrowers | borrowers:read | SDE-1 | FR-BOR-03 | List; name prefix with `q` |
| POST | /borrowers/search | borrowers:read | SDE-1 | FR-BOR-02, FR-BOR-03 | Added CX-A.05: exact PAN or phone lookup with values in the body (blind index; phone per OD-12) |
| POST | /borrowers | borrowers:write | SDE-1 | FR-BOR-01, FR-BOR-02 | |
| GET | /borrowers/{id} | borrowers:read | SDE-1 | FR-BOR-01, NFR-SEC-04 | `unmask=true` requires pii:read and writes a pii.unmasked audit event |
| PATCH | /borrowers/{id} | borrowers:write | SDE-1 | FR-BOR-01 | If-Match required |
| DELETE | /borrowers/{id} | borrowers:write | SDE-1 | FR-BOR-01 | Soft delete; If-Match required |
| POST | /borrowers/{id}/documents | documents:write | SDE-1 | FR-DOC-01, FR-DOC-02 | Multipart; 201 with UPLOADED at SDE-1, 202 with QUEUED from SDE-2 |
| GET | /borrowers/{id}/documents | documents:read | SDE-1 | FR-DOC-02 | Added CX-A.03: list a borrower's documents |
| GET | /documents/{id} | documents:read | SDE-1 | FR-DOC-02 | |
| GET | /documents/{id}/content | documents:read | SDE-1 | FR-DOC-01 | `Content-Disposition: attachment` |
| GET | /loan-products | products:read | SDE-1 | FR-PRD-01 | |
| POST | /loan-products | products:manage | SDE-1 | FR-PRD-01 | |
| PATCH | /loan-products/{id} | products:manage | SDE-1 | FR-PRD-01 | If-Match required |
| GET | /loan-applications | applications:read | SDE-1 | FR-APP-01, FR-RPT-01 | Filter by status, borrowerId, productId |
| POST | /loan-applications | applications:write | SDE-1 | FR-APP-01 | |
| GET | /loan-applications/{id} | applications:read | SDE-1 | FR-APP-01, FR-APP-04 | Includes `allowedActions` |
| PATCH | /loan-applications/{id} | applications:write | SDE-1 | FR-APP-01, FR-APP-04 | DRAFT only; If-Match required |
| POST | /loan-applications/{id}/actions/submit | applications:submit | SDE-1 | FR-APP-02, FR-APP-03, FR-APP-04 | |
| POST | /loan-applications/{id}/actions/withdraw | applications:submit | SDE-1 | FR-APP-02, FR-APP-03, FR-APP-04 | Reason required |
| GET | /loan-applications/{id}/history | applications:read | SDE-1 | FR-APP-03 | |
| POST | /calculations/emi | calculations:use | SDE-1 | FR-FIN-01, NFR-FIN-02 | Stateless |
| POST | /calculations/dti | calculations:use | SDE-1 | FR-FIN-02 | Stateless |
| GET | /dashboard/summary | dashboard:read | SDE-1 | FR-RPT-01 | |
| POST | /auth/password-reset/confirm | public, rate-limited | SDE-2 | FR-IAM-10 | Token in the body; one 404 for every link that does not work; ends every session and starts none. A link is created by an operator's script, never by a route |
| POST | /auth/mfa/enroll | session | SDE-2 | FR-IAM-09 | Returns secret and otpauth URI once; added CX-A.05 |
| POST | /auth/mfa/verify | session | SDE-2 | FR-IAM-09 | Confirms enrolment; returns recovery codes once; added CX-A.05 |
| POST | /auth/mfa/challenge | public (mfaToken), rate-limited | SDE-2 | FR-IAM-09 | Second login step with a TOTP or recovery code; added CX-A.05 |
| POST | /auth/mfa/recovery-codes | session | SDE-2 | FR-IAM-09 | Regenerates recovery codes; added CX-A.05 |
| POST | /borrowers/{id}/consents | consents:manage | SDE-2 | FR-CON-01 | |
| POST | /consents/{id}/revoke | consents:manage | SDE-2 | FR-CON-03 | |
| POST | /documents/{id}/actions/reprocess | documents:write | SDE-2 | FR-DOC-02, FR-CON-02 | |
| GET | /documents/{id}/transactions | documents:read | SDE-2 | FR-TXN-01 | |
| PATCH | /transactions/{id}/category | transactions:recategorize | SDE-2 | FR-TXN-03 | |
| POST | /borrowers/{id}/financial-profiles | profiles:create | SDE-2 | FR-FIN-03, FR-FIN-04 | |
| GET | /financial-profiles/{id} | profiles:read | SDE-2 | FR-FIN-03 | |
| GET | /policies and /policies/{id}/versions | policies:read (proposed, OD-10) | SDE-2 | FR-POL-01 | Read access separated from manage (CX-A.05) |
| POST, PATCH | /policies and /policies/{id}/versions | policies:manage | SDE-2 | FR-POL-01 | |
| POST | /policies/{id}/versions/{v}/actions/publish | policies:publish | SDE-2 | FR-POL-02 | |
| POST | /loan-applications/{id}/assessments | assessments:run | SDE-2 | FR-ASM-01 | |
| GET | /assessments/{id} | assessments:read | SDE-2 | FR-ASM-01 | |
| GET | /underwriting/cases | underwriting:read (proposed, OD-10) | SDE-2 | FR-UW-01, FR-UW-02 | `?status=`, `?assignee=me` (the caller's own cases) |
| POST | /underwriting/cases/{id}/{claim, assign, decisions, checker-approve, checker-return} | underwriting:claim, underwriting:assign, underwriting:decide, underwriting:approve-as-checker, underwriting:return | SDE-2 | FR-UW-02 to FR-UW-05 | If-Match and Idempotency-Key on every action |
| GET | /underwriting/assignees | underwriting:assign | SDE-2 | FR-UW-02 | Active members holding underwriting:decide, for assign; by name, `?limit=` (1 to 200, default 200) and `?cursor=` |
| GET | /loan-applications/{id}/dossier | audit:read | SDE-2 | FR-AUD-03 | |
| POST | /integrations/lms/events | integration key (HMAC) | SDE-2 | FR-PF-01 | Idempotent on external event id |
| GET | /audit-events and /audit-events/verify | audit:read | SDE-2 | FR-AUD-02 | |
| POST, GET | /reports and /reports/{id} | reports:create, reports:read | SDE-2 | FR-RPT-02 | |
| GET | /portfolio/loans, /portfolio/signals, /portfolio/segments | portfolio:read | SDE-3 | FR-PF-02, FR-PF-03, FR-PF-04 | |
| GET, POST | /models, /models/{id}/metrics, /models/{id}/actions/approve | models:read, models:approve | SDE-3 / Staff | FR-ML-01, FR-ML-03, FR-ML-04 | |
| GET | /platform/tenants and /platform/tenants/{id} | platform-tenants:read (platform admin token) | SDE-2 | FR-ORG-03 | Added 2026-12-15 (PA-F-33). A tenant access token gets 403 FORBIDDEN on every /platform route |
| POST | /platform/tenants/{id}/actions/suspend, /reactivate, /offboard | platform-tenants:manage (platform admin token) | SDE-2 | FR-ORG-03 | If-Match; audited in the platform chain and the tenant chain (PA-F-33) |
| POST | /platform/break-glass and /platform/break-glass/{id}/actions/approve | platform-break-glass:request, platform-break-glass:approve | Staff | FR-ORG-04, FR-ORG-06 | Approver differs from requester; READ_ONLY by default; at most 4 hours (PA-F-33) |

### Health endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | /healthz | none | Process liveness; no dependency checks; returns no tenant data |
| GET | /readyz | none | Readiness: PostgreSQL, MongoDB and Redis reachable; 503 SERVICE_UNAVAILABLE otherwise |

## Internal API: Node to Python (SDE-2 onward)

**Network and authentication:**
- **Network:** the intelligence service is reachable only inside the cluster network (Kubernetes NetworkPolicy: only api and worker pods). It is never exposed through the ingress.
- **Authentication:** `Authorization: Bearer <service token>`. The token is a shared secret from a Kubernetes Secret, rotated by overlapping two valid tokens. mTLS is evaluated at Staff level.
- **Tenant data:** every request carries `organizationId` and `requestId` in the body for logging and tracing. Python never writes to CredX databases.

| Endpoint | Purpose | Caller | Timeout | Retry rule | Level |
|---|---|---|---|---|---|
| POST /v1/extract | Text and table extraction from a text-layer PDF or CSV; reports NO_TEXT_LAYER | Worker (document.process) | 60 s | No in-call retry. The BullMQ job retries 3 times with exponential backoff. NO_TEXT_LAYER and other permanent reasons are not retried. | SDE-2 |
| POST /v1/classify-transactions | Clean, extract counterparty, categorize rows | Worker | 10 s | Same as extract (idempotent pure computation) | SDE-2 |
| POST /v1/features | Compute the feature vector from supplied data | Worker | 10 s | Retried by the job | SDE-2 / SDE-3 |
| POST /v1/score | PD, risk grade, SHAP reasons | Worker (assessment) | 2 s | One immediate retry within the job. Then the assessment completes as "policy only, model unavailable" and is flagged for review (ADR-006). | SDE-3 |
| GET /v1/models | Loaded model versions and hashes | Worker, readiness | 2 s | None | SDE-3 |
| GET /healthz | Liveness | Kubernetes probes | 1 s | None | SDE-2 |

**Contracts and failure handling:**
- **Contracts:** request and response bodies are JSON Schema files in `contracts/` at the repository root, created at SDE-2, for example `contracts/intelligence/extract.request.schema.json`. Jest (Node side) and Pytest (Python side) both validate against them (contract tests).
- **Money:** crosses this boundary as minor-unit strings only.
- **Circuit breaker:** after repeated failures the worker stops calling the service for a short cool-down window. Thresholds are defined at SDE-3 with measurements.

## Related ADRs

- [ADR-0003](../adr/0003-money-as-integer-minor-units.md): Money as integer minor units
- [ADR-0006](../adr/0006-python-intelligence-service-over-http.md): Python intelligence service over HTTP
- [ADR-0011](../adr/0011-jwt-access-and-rotating-refresh-tokens.md): JWT access and rotating refresh tokens
