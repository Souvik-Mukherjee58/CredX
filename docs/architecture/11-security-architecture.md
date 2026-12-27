# 11 Security architecture (A11)

This is the one-page entry point to CredX security: what the five security documents cover, the controls catalogue that ties every control to threats, requirements and tests, and the cross-cutting rules for the SDLC, browser security, uploads and secrets.

- **Source:** derived from blueprint section 10 in the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Regulatory context:** the assumed context is India (OD-05). CredX documents alignment and gaps; it claims no regulatory compliance.

| Document | Covers |
|---|---|
| [Authentication](authentication.md) | Registration, login, refresh, logout, invitations, password reset, hashing, tokens, CSRF, lockout, MFA, role version |
| [Authorization](authorization.md) | Permission catalogue, roles, authority limits, maker-checker, overrides, enforcement points, PII unmasking, platform administration and break-glass |
| [Multi-tenancy](multi-tenancy.md) | Tenancy model, four isolation layers, isolation across every store and channel, isolation test suite, tenant lifecycle |
| [Threat model](../security/threat-model.md) | Trust boundaries, assets, 36 STRIDE threats, known gaps |
| [Privacy and consent](../security/privacy-and-consent.md) | Data inventory, consent model, retention, data-subject requests, encryption and keys, log redaction, regulatory alignment notes |

## Controls catalogue

Every control mitigates at least one threat (T-xx in the [threat model](../security/threat-model.md)), traces to requirement IDs in [04 Requirements](../product/04-requirements.md), and has a verification.

| Control ID | Control | Threats mitigated | Requirement IDs | Level | Verification |
|---|---|---|---|---|---|
| SC-01 | argon2id password hashing (19 MiB, t=2, p=1) with rehash-on-login; password policy of at least 12 characters plus the breached-password list | T-01, T-30 | NFR-SEC-03 | SDE-1 | Hash-format test; policy tests; hashing cost measured at SDE-3 |
| SC-02 | Auth rate limits (10 per minute per IP) and lockout (5 failures in 15 minutes, 15-minute lock, audited) | T-01, T-07, T-29, T-30 | FR-IAM-04 | SDE-1 | Lockout test; rate-limit test |
| SC-03 | Short-lived access JWT (15 minutes) held in memory only | T-03 | FR-IAM-02, NFR-SEC-06 | SDE-1 | Token-lifetime test; web storage test |
| SC-04 | Refresh rotation on every use, hashed storage, family revocation on reuse, 7-day sliding and 30-day absolute lifetime | T-02 | FR-IAM-03, FR-IAM-06 | SDE-1 | Token reuse test |
| SC-05 | CSRF protection: SameSite=Strict cookie plus X-CSRF header on cookie routes | T-02 | FR-IAM-02 | SDE-1 | Missing-header test (403) |
| SC-06 | TOTP MFA for mandatory roles, hashed recovery codes | T-01 | FR-IAM-09 | SDE-2 | MFA login and recovery tests |
| SC-07 | Session, role-version (rv) and tenant status check on every request, never cached | T-02, T-03, T-08, T-33 | FR-IAM-06, FR-IAM-11, FR-ORG-03 | SDE-1 | Stale-rv test (401 TOKEN_EXPIRED); suspended-tenant test; ended-session tests (`session-end.test.js`) |
| SC-08 | Route authorization middleware with a route-table completeness test | T-31, T-36 | FR-IAM-07, FR-ORG-04 | SDE-1 | Role negative tests for every role and route |
| SC-09 | Service-level authority limits, maker-checker, no-escalation rule for roles, system-role grant table and no self role change (CX-A.R01), invitation acceptance that never writes an existing user's password, immutable published policies | T-11, T-17, T-32, T-33, T-37 | FR-UW-03, FR-UW-04, FR-UW-07, FR-IAM-05, FR-IAM-08, FR-IAM-12, FR-POL-02 | SDE-1, SDE-2 | Maker-checker, authority and escalation tests |
| SC-10 | Tenant only from the token; strict request validation (unknown fields rejected) | T-08, T-15, T-21 | FR-ORG-01 | SDE-1 | Validation tests; organizationId injection test |
| SC-11 | Repository tenant scoping through AsyncLocalStorage (Postgres and Mongo) | T-21, T-26 | FR-ORG-01, NFR-SEC-01 | SDE-1 | Repository scan test; repository isolation tests |
| SC-12 | Composite foreign keys (SDE-1) and row-level security with SET LOCAL (SDE-2) | T-21, T-26 | FR-ORG-01, NFR-SEC-01 | SDE-1, SDE-2 | Constraint tests; RLS bypass attempt; single-connection pool test |
| SC-13 | Isolation test suite on every CI build | T-21, T-26 | NFR-SEC-01 | SDE-1 | Suite output in CI |
| SC-14 | Field encryption (AES-256-GCM, envelope keys) and blind indexes with a separate key | T-25 | FR-BOR-02, NFR-SEC-04, NFR-SEC-08 | SDE-1, SDE-2 | Database inspection test; key rotation drill (Staff) |
| SC-15 | PII masked by default; unmask needs pii:read and is audited | T-23 | NFR-SEC-04 | SDE-1 | Masking tests; pii.unmasked audit test |
| SC-16 | Log redaction paths and URL serializer; generic error responses | T-22 | NFR-SEC-11, NFR-SEC-09 | SDE-1 | Log redaction test; error-body test |
| SC-17 | Append-only tables (trigger plus no UPDATE or DELETE grant), audit events in the same transaction, hash chain from SDE-2 | T-11, T-12, T-17, T-18, T-19 | FR-AUD-01, FR-AUD-02, NFR-AUD-02, NFR-FIN-07 | SDE-1, SDE-2 | Trigger and grant tests; chain verification test |
| SC-18 | Optimistic concurrency (If-Match) and idempotency keys | T-16 | FR-APP-04, NFR-FIN-03 | SDE-1, SDE-2 | 412 and 409 tests; replay tests |
| SC-19 | Upload controls and parser limits (see Upload controls) | T-10, T-28 | FR-DOC-01, NFR-SEC-07 | SDE-1, SDE-2 | Malicious PDF set; timeout test |
| SC-20 | Statement reconciliation with zero tolerance, PDF metadata flags, anomaly detection, human review | T-09 | FR-DOC-05, NFR-FIN-04, FR-PF-03 | SDE-2, SDE-3 | Reconciliation fixtures; anomaly fixtures |
| SC-21 | LMS webhook HMAC per tenant, 5-minute timestamp window (target), idempotency on external event id | T-04, T-20 | FR-PF-01 | SDE-2 | Signature, window and replay tests |
| SC-22 | Internal service token for Python and Kubernetes NetworkPolicies for Python, data stores and Kafka | T-05, T-14 | NFR-SEC-10 | SDE-2, SDE-3 | Service-token misuse test; network policy check in staging |
| SC-23 | Kafka schema validation on produce and consume, tenant check, per-topic PII policy | T-14, T-27 | NFR-REL-03, NFR-SEC-04 | SDE-3 | Kafka message validation test; no-PII scan |
| SC-24 | Model artifact SHA-256 verification and approval workflow | T-13 | FR-ML-01, FR-ML-04 | SDE-3, Staff | Tampered artifact test |
| SC-25 | Secrets only from environment variables or Kubernetes Secrets; gitleaks in CI | T-35 | NFR-SEC-02 | SDE-1 | gitleaks output |
| SC-26 | Dependency governance: dependency register, lockfiles, `npm ci`, npm audit and pip-audit | T-34 | NFR-SEC-05 | SDE-1, SDE-2 | Audit output in CI |
| SC-27 | Security headers, CSP and CORS allow-list (see Browser security) | T-03 | NFR-SEC-06 | SDE-1 | Header tests |
| SC-28 | Rate limits per user and IP, per-tenant job concurrency guard, body limits | T-28, T-29 | NFR-PERF-01, NFR-REL-02 | SDE-1, SDE-2 | Rate-limit and per-tenant guard tests |
| SC-29 | Export controls: permission, masking, audit, expiring links, volume alert | T-23 | FR-RPT-02, FR-RPT-03 | SDE-2 | Export audit and alert tests |
| SC-30 | Break-glass: at most 4 hours, second-admin approval, reason, tenant-chain audit, owner notification | T-19, T-36 | FR-ORG-04, FR-ORG-06 | Staff | Break-glass audit test |
| SC-31 | Single-use, hashed, short-lived invitation and reset tokens kept out of URLs | T-06, T-07 | FR-IAM-05, FR-IAM-10 | SDE-1, SDE-2 | Reuse, expiry and log tests |
| SC-32 | Uniform authentication responses (no account enumeration) | T-01, T-07, T-24 | NFR-SEC-09 | SDE-1 | Response-equality tests |

## Secure SDLC

| Item | Rule | Level |
|---|---|---|
| Dependency register | Every package is approved before first use; a library outside the mandated stack is Proposed until its open decision is Decided | SDE-1 |
| Lockfiles | `package-lock.json` and the Python lock file are committed; CI installs with `npm ci` and locked Python installs only | SDE-1 (Node), SDE-2 (Python) |
| Dependency audit | `npm audit` (SDE-1) and pip-audit (Proposed, OD-06f, SDE-2) in CI; high or critical findings fail the build unless a dated exception is recorded (NFR-SEC-05) | SDE-1, SDE-2 |
| Secret scanning | gitleaks (Proposed, OD-06e) on every push and pull request (NFR-SEC-02) | SDE-1 |
| Code review checklist | Every change touching a route, repository, job or event is checked for: tenant scoping, authorize() on the route, strict Zod schema, audit event in the same transaction, no PII in logs or Kafka, money never as Number, If-Match on state changes, tests naming requirement IDs | SDE-1 |
| Branch protection | Default branch protected: CI green and one review required (CX-A.06 defines the workflow) | SDE-1 |
| Security tests in CI | The tests listed in Security testing for the current level run on every build | SDE-1 onward |

## Browser security

**Response headers for the SPA (served by nginx):**

```text
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=()
Cross-Origin-Opener-Policy: same-origin
```

**Header notes:**
- **Inline styles:** `style-src-attr 'unsafe-inline'` allows inline style attributes that chart and layout components set. Inline `<script>` and `eval` are never allowed.
- **API:** the API sends helmet defaults plus `Cache-Control: no-store` on every JSON response.

**SPA rules:**
- **Tokens:** the access token lives in memory only; there is a silent refresh on load and before expiry; localStorage and sessionStorage are never used for tokens.
- **Permission gating:** buttons and menus are hidden based on the session's permission list and each resource's `allowedActions`. This is **display only**; the API enforces.
- **Rendering:** no `dangerouslySetInnerHTML` with server data, and React's default escaping is relied on.

**CORS:**
- **Origins:** an exact allow-list of the web app origins from configuration. No wildcard and no reflection of the request origin.
- **Credentials:** allowed only where the refresh cookie is used (`/api/v1/auth/refresh`, `/api/v1/auth/logout`).
- **Allowed headers:** `Authorization`, `Content-Type`, `If-Match`, `Idempotency-Key`, `X-CSRF`, `X-Request-Id`.
- **Exposed headers:** `ETag`, `X-Request-Id`, `Retry-After`.

## Upload controls

1. **Type:** only PDF and CSV, checked by extension and by magic bytes (`%PDF-` for PDF; UTF-8 text without NUL bytes for CSV).
2. **Size:** at most 20 MB, enforced while streaming: nothing past the limit is kept, and the rest is read and dropped so the client hears the 400.
3. **PDF check:** a PDF is accepted only when all of it is understood; anything else is refused at upload (400 VALIDATION_FAILED, with the reason). It is an allow-list (`pdf-allowed.js`), not a search for bad patterns:
   - **Every byte has a place:** the file is a header, objects, cross-reference sections, and white space or comments between them. An object or trailer that a viewer could find elsewhere (in a string, a comment or the data of a stream) is refused.
   - **Objects:** numbers, names, strings, arrays, dictionaries and references, nested at most 32 deep. Names are read after their `#xx` escapes. A key given twice in one dictionary is refused.
   - **Names:** every dictionary key must be in the list of standard keys for pages, text, images, links, forms, signatures and tagging. `/Type`, `/Subtype`, filters and what stands where an action does have lists of their own. Keys may be free only where the format lets the producer choose them (fonts, images, document information, the states of a tick box), and an object with free names may be used nowhere else. So scripts, attached files, media, 3D, launching a program, sending a form, XFA, data in another file and any key nobody has thought about are refused for the same reason: they are not in the list. Private keys of known producers are accepted one by one, by exact name and with the value the producer gives them, never by a prefix or a pattern.
   - **Links:** an action may go to a page, open a web, mail or phone address, or turn the page.
   - **Streams:** a length is required and must agree with `endstream`; the filters are the nine standard ones by their full names. Object streams and cross-reference streams must say what they are, use no filter or plain `/FlateDecode`, and are read like the rest: each object exactly where the index says, with nothing between. A stream with `/N` must be a colour profile. At most 20,000 streams and 64 MB inflated.
   - **Fast web view** (linearized files): the hint stream has a number as `/S`, which is refused everywhere else. It is accepted only as the stream that `/H` of the very first object leads to, exactly from its start to its end, with only the keys of annex F of the standard, numbers inside the data as their values, and tables whose headers are possible.
   - **Cross-reference data:** each entry must lead to the object it names, at a place that was read. The catalog, the page tree and its pages must be there, each page used once, so the page count is the one a viewer shows (at most 200).
   - **Later versions of a file** (saved changes, signatures) are read like the first one, so a script in an older or a newer version is found.
   - **What is not looked into:** page content, fonts, images and XML metadata. They cannot hold objects, but a fault in a viewer's font or image code is not found here.
   - **Encrypted PDFs** are refused.
   - **Proof:** 27 files from fourteen real producers and tools must pass (`pdf-scan-producers.test.js`); hostile content in random spacing, escapes, nesting, streams and file versions must not (`pdf-scan-mutations.test.js`).
   - **Isolation:** the scan runs in a worker thread, never on the API event loop, with a time limit (`PDF_SCAN_TIMEOUT_MS`, 5 s; the thread is terminated), a heap limit (`PDF_SCAN_MEMORY_MB`, 256 MB) and bounded concurrency (`PDF_SCAN_CONCURRENCY`, 2, with `PDF_SCAN_QUEUE`, 16, waiting; beyond that 503 with Retry-After). A file the scan could not finish is refused, never stored. The API refuses to start when `--max-old-space-size` is set on its command line or in `NODE_OPTIONS`, or when a scan worker's measured heap exceeds the limit: that flag is inherited by worker threads and overrides their heap limit (finish run, task 9).
   - **SDE-1:** files are only stored and served back as attachments, so the residual risk is limited to download.
4. **Parsing limits (SDE-2):**
   - at most 200 pages (target);
   - a per-job timeout;
   - a limit on total decompressed stream size (target 200 MB) to stop decompression bombs.
5. **Where parsing runs:** in the Python service container, which has no database credentials, a read-only root filesystem and memory limits.
6. **Storage and download:** files are stored in GridFS, never on a web-served path, and served back only through the authorized content endpoint with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and one of two types, `application/pdf` or `text/csv` (a database constraint), whatever the check said.
7. **Duplicates:** rejected by SHA-256 per borrower.
8. **Malware scanning:** not available. This is a known gap and a Staff decision ([Threat model](../security/threat-model.md)).

## Secrets management

| Secret | Source | Rotation |
|---|---|---|
| JWT signing key (HS256 at SDE-1; RS256 key pair with kid at Staff) | Kubernetes Secret; environment variable in development | Staff: overlapping keys by kid |
| Field-encryption master key | Kubernetes Secret | Designed SDE-2, drilled Staff ([Privacy and consent](../security/privacy-and-consent.md)) |
| Blind-index master key | Kubernetes Secret, separate from the master key | Only after suspected compromise; Staff drill |
| Python service token | Kubernetes Secret, mounted in worker and Python pods | Two valid tokens overlap during rotation |
| LMS HMAC keys | Per tenant, encrypted in `integration_keys` | Per tenant, with overlap |
| Database, Redis and Kafka credentials | Kubernetes Secrets | Staff runbook |

**Rules:**
- **Never in the repository or images:** no secret is stored in the repository, in images or in `.env` files committed to git. `.env.example` holds only fake placeholders.
- **Fail fast:** configuration is parsed with Zod at start-up, and the process refuses to start if a required secret is missing (NFR-SEC-02).
- **No vault:** no vault product is used unless proposed through an open decision.

## Security testing by level

| Level | Tests |
|---|---|
| SDE-1 | Tenant isolation suite (every endpoint, 404, no side effects); role negative tests for every role and route; refresh-token reuse; lockout and auth rate limits; log redaction; uniform auth responses; organizationId injection; masking; security headers; gitleaks and npm audit in CI |
| SDE-2 | RLS bypass attempt with a deliberately unscoped query; single-connection pool leak test; IDOR on documents and on content download; malicious PDF set (JavaScript, embedded file, decompression bomb, over-limit pages, encrypted PDF); webhook signature, timestamp-window and replay tests; maker-checker and authority tests; MFA tests; export audit; pip-audit |
| SDE-3 | Kafka message validation (schema, tenant mismatch, poison message to the DLQ); no-PII topic scan; Python service-token misuse; tampered model artifact; performance of argon2id, rate limits and RLS measured under load |
| Staff | Key rotation drill (master key re-wrap and tenant DEK rotation); break-glass audit test; JWT RS256 key rotation; backup restore with encrypted fields |
| Principal | Threat-model review against the built system; failure-injection results for security controls; penetration-style review of the isolation layers |

## Related ADRs

- [ADR-0002](../adr/0002-shared-schema-multi-tenancy.md): Shared-schema multi-tenancy
- [ADR-0011](../adr/0011-jwt-access-and-rotating-refresh-tokens.md): JWT access and rotating refresh tokens
