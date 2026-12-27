# Threat model

This document lists CredX's assets, trust boundaries and threats (STRIDE), with the control, requirement, test and residual risk for each. Level-based checks against it happen at every gate, and Principal level reviews it against the built system.

- **Part of:** the [security architecture](../architecture/11-security-architecture.md). Derived from blueprint section 10 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Controls:** the IDs in the Controls column (SC-xx) are defined in the [controls catalogue](../architecture/11-security-architecture.md).
- **Kafka:** included, because [10 Event architecture](../architecture/10-event-architecture.md) exists.

## Data flow and trust boundaries

```mermaid
flowchart LR
    subgraph internet["Internet - untrusted"]
        user["Lender staff browser"]
        lms["Lender LMS"]
    end
    subgraph edge["Boundary 1 - ingress, TLS termination"]
        ing["Ingress"]
    end
    subgraph app["Boundary 2 - application zone"]
        api["API process"]
        wrk["Worker process"]
    end
    subgraph ml["Boundary 4 - intelligence zone, no database credentials"]
        py["Python intelligence service"]
    end
    subgraph data["Boundary 3 - data zone"]
        pg[("PostgreSQL")]
        mg[("MongoDB and GridFS")]
        rd[("Redis")]
        kf[("Kafka, SDE-3")]
        vol[("Model artifacts volume, read-only to Python")]
    end
    user -- "HTTPS, bearer JWT, refresh cookie" --> ing
    lms -- "HTTPS, HMAC-signed events (boundary 5)" --> ing
    ing -- "HTTP inside cluster" --> api
    api --> pg
    api --> mg
    api --> rd
    wrk --> pg
    wrk --> mg
    wrk --> rd
    wrk -- "internal HTTP, service token" --> py
    wrk -- "outbox relay, SDE-3 (boundary 6)" --> kf
    kf -- "scoring requests, SDE-3" --> py
    py -- "scoring results, SDE-3" --> kf
    py --> vol
```

The diagram shows the six trust boundaries:
1. **Internet to ingress.**
2. **Ingress to the application processes.**
3. **Application processes to the data stores.**
4. **Worker to the Python service**, which holds no database credentials.
5. **The inbound LMS webhook.**
6. **Kafka at SDE-3.**

## Assets

| Asset | Where | Why it matters |
|---|---|---|
| Borrower PII (name, date of birth, PAN, phone, account numbers, identifiers) | PostgreSQL (encrypted fields), GridFS, extraction payloads | Identity theft, privacy harm, regulatory exposure for the lender |
| Financial documents (statements) | GridFS | Contain full transaction history and personal details |
| Transactions and profiles | PostgreSQL, MongoDB | Reveal income, spending and obligations |
| Credit decisions and assessments | PostgreSQL | Their integrity is the lender's core control |
| Audit trail | PostgreSQL `audit_events` | Evidence for disputes and supervision |
| Model artifacts | Models volume | A replaced model silently changes recommendations |
| Credentials and keys | Kubernetes Secrets: JWT signing key, master key, blind-index key, service token, LMS HMAC keys, database passwords | Compromise undermines every other control |
| Tenant configuration (policies, products, roles) | PostgreSQL | A changed policy changes every later recommendation |

## Threats

**Ratings:** Likelihood and Impact are L (low), M (medium) or H (high). They are qualitative judgements, reviewed at Principal level.

| ID | Component | STRIDE category | Threat | Likelihood | Impact | Controls | Requirement IDs | Test | Residual risk | Level |
|---|---|---|---|---|---|---|---|---|---|---|
| T-01 | Login | Spoofing | Credential stuffing or brute force against staff accounts | H | H | SC-01, SC-02, SC-06, SC-32 | FR-IAM-04, FR-IAM-09, NFR-SEC-03 | Lockout test; auth rate-limit test; MFA required for mandatory roles | Slow, distributed stuffing below rate limits until MFA covers every privileged user | SDE-1, SDE-2 |
| T-02 | Session | Spoofing | Theft and replay of a refresh token | M | H | SC-04, SC-05 | FR-IAM-03, FR-IAM-06 | Token reuse test: replaying a rotated token revokes the family, and its access tokens stop on the next request | A thief who refreshes before the user can act until the user's next refresh or logout-all | SDE-1 |
| T-03 | Web app | Spoofing | Access token stolen through cross-site scripting | M | H | SC-03, SC-07, SC-27 | NFR-SEC-06 | CSP header test; test that no token is written to web storage; ended-session tests | Script injection still acts inside the live session; a copied token works until it expires (15 minutes) or its session ends, whichever is first | SDE-1 |
| T-04 | LMS webhook | Spoofing | Forged booking or repayment events | M | H | SC-21 | FR-PF-01 | Signature test (bad HMAC returns 401); replay outside the time window returns 401 | A lender's leaked HMAC key; rotation is per tenant | SDE-2 |
| T-05 | Intelligence service | Spoofing | Leaked Python service token used to call the service | L | M | SC-22 | NFR-SEC-10 | Service-token misuse test: wrong or missing token returns 401; a pod outside the policy cannot connect | An attacker inside the cluster can request computations on data they supply; the service holds no stored data | SDE-2 |
| T-06 | Invitations | Spoofing | Invitation link intercepted and redeemed by someone else | M | M | SC-31 | FR-IAM-05 | Reuse and expiry tests; token absent from server logs | Interception before the invitee redeems it within 72 hours | SDE-1 |
| T-07 | Password reset | Spoofing | Reset flow abused to take over an account | M | H | SC-31, SC-32, SC-02, SC-17 | FR-IAM-10, NFR-SEC-09 | Single-use, expiry, race and session-revocation tests; the API's database role cannot create a link; operator and reason audited | An operator deceived about who is asking, or acting in bad faith: the audit trail shows it afterwards and the runbook's call-back makes it harder | SDE-2 |
| T-08 | Suspended tenant | Spoofing | Users of a suspended organization keep working with existing tokens | L | M | SC-07, SC-10 | FR-ORG-03 | Suspension test: existing access token gets 401, refresh fails | None significant | SDE-2 |
| T-09 | Statements | Tampering | Doctored statement PDF submitted to inflate income | M | H | SC-20 | FR-DOC-05, NFR-FIN-04, FR-PF-03 | Reconciliation fixture off by one paisa gives UNRECONCILED; metadata-flag fixture | **Detection is limited:** a well-made forgery that reconciles may pass; human review remains the control | SDE-2, SDE-3 |
| T-10 | Uploads | Tampering | Malicious PDF: embedded JavaScript, embedded files, decompression bomb, excessive pages | M | H | SC-19 | FR-DOC-01, NFR-SEC-07 | Malicious PDF set: each sample is rejected or ends REJECTED within the timeout; hostile content in random forms is never accepted | The check accepts only structure it understands, but does not look into fonts and images; **no malware scanning** (gap) | SDE-2 |
| T-11 | Decisions | Tampering | A decision changed after the fact | L | H | SC-17, SC-09 | FR-UW-04, FR-AUD-02, NFR-AUD-02 | Update-trigger test on decisions and history; chain verification detects a direct edit | A database superuser can still edit rows; verification detects it but cannot prevent it | SDE-2 |
| T-12 | Audit trail | Tampering | Audit events deleted or altered | L | H | SC-17 | FR-AUD-01, FR-AUD-02, NFR-AUD-02 | Grant test (the app role has no UPDATE or DELETE on audit_events); trigger test; verify test | Superuser access; external anchoring of chain heads is a Staff decision | SDE-1, SDE-2 |
| T-13 | Model artifacts | Tampering | A model artifact replaced on the volume | L | H | SC-24 | FR-ML-01, FR-ML-04 | Tampered artifact test: load refused on hash mismatch (`apps/api/tests/unit/scoring/registry.test.js`, `apps/api/tests/integration/scoring.test.js`); only an APPROVED version serves | Replacement of both an artifact and its registry entry (`apps/api/models/registry.json`, ADR-0019) by someone who can change the repository or the image; code review and signed images are the controls | SDE-3 |
| T-14 | Kafka | Tampering | Message injection into a topic | L | H | SC-23, SC-22 | NFR-REL-03, NFR-SEC-10 | Kafka message validation test: invalid schema or a tenant mismatch goes to the DLQ | Without broker authentication (until Staff) a compromised pod in the allowed set could inject valid-looking messages | SDE-3 |
| T-15 | API | Tampering | Mass assignment: injecting organizationId, status or version into request bodies | M | H | SC-10 | FR-ORG-01, FR-APP-02 | Strict validation tests: unknown fields return 400 | None significant | SDE-1 |
| T-16 | API | Tampering | Lost update when two users edit the same record | M | M | SC-18 | FR-APP-04, NFR-FIN-03 | If-Match missing returns 412, stale returns 409 | None significant | SDE-1 |
| T-17 | Policies | Tampering | Policy changed to alter recommendations without oversight | M | H | SC-09, SC-17 | FR-POL-02, FR-UW-08 | Published version is immutable; publish requires policies:publish; audit event present | One RISK_MANAGER can publish alone (no four-eyes in the blueprint) | SDE-2 |
| T-18 | Decisions | Repudiation | A user denies approving a loan | M | H | SC-17 | FR-AUD-01, FR-APP-03 | Audit event test: user, session family, IP and request id recorded for every decision | Shared or stolen credentials (mitigated by MFA) | SDE-1 |
| T-19 | Platform | Repudiation | A platform admin denies accessing tenant data | L | H | SC-30, SC-17 | FR-ORG-04, FR-ORG-06 | Break-glass audit test: grant, approval and each access in the tenant chain; owner notified | Collusion of two platform admins (both identities recorded) | Staff |
| T-20 | LMS webhook | Repudiation | A lender disputes having sent a repayment event | L | M | SC-21 | FR-PF-01 | Stored event with signature verification result, receipt time and external event id | None significant | SDE-2 |
| T-21 | API | Information disclosure | IDOR across tenants: reading another lender's borrower or document by id | H | H | SC-10, SC-11, SC-12, SC-13 | NFR-SEC-01, FR-ORG-01 | Isolation suite (every endpoint, 404, no side effects) | None known; continuously tested | SDE-1 |
| T-22 | Logs and errors | Information disclosure | PII, tokens or passwords in logs or error messages | M | H | SC-16 | NFR-SEC-11, NFR-SEC-09, NFR-SEC-04 | Log redaction test over the borrower journey; error responses contain no stack, SQL or PII | New fields added without redaction paths (the test catches known patterns only) | SDE-1 |
| T-23 | Reports | Information disclosure | Mass export of borrower data by an insider | M | H | SC-29, SC-15 | FR-RPT-02, FR-RPT-03 | Export is audited, masked without pii:read, link expires; volume alert fires on the fixture | An authorized user copying data screen by screen | SDE-2 |
| T-24 | Registration and login | Information disclosure | Account enumeration through different responses | M | L | SC-32 | NFR-SEC-09 | Login and reset responses identical for known and unknown emails | Registration reveals a taken email through 409 (accepted, rate-limited). At SDE-1 the token holder of an invitation (the inviting admin, who knows the email) can tell from acceptance outcomes whether the email has an account; accepted, closes at SDE-2 when links are emailed only to the invitee (CX-A.R06) | SDE-1 |
| T-25 | Database and backups | Information disclosure | Theft of a database dump or backup | L | H | SC-14 | NFR-SEC-04, NFR-SEC-08 | Database inspection test: no plaintext PAN, phone or account numbers | Names, dates of birth and transactions are not field-encrypted; backup encryption is a Staff decision | SDE-1, SDE-2 |
| T-26 | Connection pool, caches, jobs | Information disclosure | Tenant context leaking between requests or jobs, or an action in one tenant changing another tenant's rows through a global user (for example deactivation revoking every session of a user who belongs to several organizations; CX-A.R07) | L | H | SC-11, SC-12, SC-13 | NFR-SEC-01 | Single-connection pool test (SDE-2); job with a mismatched orgId rejected (SDE-2); deactivation in one organization leaves the user's sessions in another untouched: `apps/api/tests/security/isolation.test.js` (SDE-1, multi-tenancy case 7) | None known | SDE-1 (deactivation case), SDE-2 (pool and jobs) |
| T-27 | Kafka | Information disclosure | PII placed in event payloads and spread to consumers | L | M | SC-23 | NFR-SEC-04 | No-PII scan of produced messages | A new event field added without review (schema review catches it) | SDE-3 |
| T-28 | Uploads and workers | Denial of service | Huge or malicious files stall workers | M | M | SC-19, SC-28 | NFR-REL-02, NFR-SEC-07 | Timeout and page-limit tests; per-tenant guard test | Parser CPU spikes within the limits | SDE-2 |
| T-29 | API | Denial of service | Request flooding, or one tenant starving others | M | M | SC-28, SC-02 | NFR-PERF-01 | Rate-limit test; per-tenant concurrency test | **No WAF** (gap); volumetric attacks rely on the hosting provider | SDE-1, SDE-2 |
| T-30 | Login | Denial of service | CPU exhaustion through argon2id hashing in a login flood, or deliberate lockout of a victim | M | M | SC-02, SC-01 | FR-IAM-04 | Rate-limit test; hashing cost measured at SDE-3 (target under 100 ms) | A victim can be locked out for 15 minutes at a time | SDE-1 |
| T-31 | API | Elevation of privilege | Analyst calls an underwriting decide endpoint | M | H | SC-08 | FR-IAM-07 | Role negative tests for every role and route | None known | SDE-1, SDE-2 |
| T-32 | Underwriting | Elevation of privilege | Underwriter approves above authority, or checks their own case | M | H | SC-09 | FR-UW-03, FR-UW-04, FR-UW-07 | Maker-checker and authority-limit tests | None known | SDE-2 |
| T-33 | Roles | Elevation of privilege | Stale permissions after a downgrade, or an admin granting themselves more through a custom role | M | H | SC-07, SC-09 | FR-IAM-08, FR-IAM-11, FR-ORG-05 | Stale rv returns 401 TOKEN_EXPIRED; escalation attempt returns 403 | None known | SDE-1, SDE-2 |
| T-34 | Supply chain | Elevation of privilege | Compromised npm or pip dependency executes in the API, worker or Python service | M | H | SC-26 | NFR-SEC-05 | npm audit and pip-audit output in CI; lockfile-only installs | A malicious release not yet known to advisories | SDE-1, SDE-2 |
| T-35 | Repository | Information disclosure | Secrets committed to the repository or baked into images | M | H | SC-25 | NFR-SEC-02 | gitleaks output on every CI run; image scan for env files | Secrets leaked outside the repository (chat, tickets) | SDE-1 |
| T-36 | Platform | Elevation of privilege | Platform admin reads tenant data without break-glass | L | H | SC-30, SC-08 | FR-ORG-04, FR-ORG-06 | Platform token returns 403 on every tenant-data endpoint | Direct database access by operators (restricted by Staff-level access controls) | Staff |
| T-37 | Invitations and role grants | Elevation of privilege | Cross-tenant takeover or unwanted membership through invitation acceptance (a self-registered tenant admin invites another tenant's user and sets their password), or privilege changes outside the grant table: granting RISK_MANAGER or admin roles to a second account, or an ORG_ADMIN demoting or deactivating an ORG_OWNER, ORG_ADMIN or RISK_MANAGER, including through POST /users or re-invitation | M | H | SC-09 | FR-IAM-05, FR-IAM-12, FR-IAM-04 | Acceptance tests for new, existing (right and wrong password) and already-member users; ORG_ADMIN disallowed-grant tests through every grant route; current-role tests for role change and deactivation; self role change and self-deactivation tests | ORG_ADMIN can still grant CREDIT_ANALYST or UNDERWRITER to second accounts it controls, gaining borrower access it lacks; since 2026-12-15 it cannot grant SENIOR_UNDERWRITER, so it cannot build a maker and checker pair (PA-F-24, safest option pending the owner). All grants are visible in the audit trail. No proof of email ownership before SDE-2: an inviter or registrant can create a global account for an email they do not own; closed by emailed links and password reset at SDE-2 (CX-A.R06, extension chosen over a new row because it is the same invitation component and control) | SDE-1 |

## Known gaps

These are stated plainly. None is hidden by a control above.

| Gap | Why | Decision point |
|---|---|---|
| Malware scanning of uploads | ClamAV (or any scanner) is not in the approved stack. Uploads are limited to text-layer PDFs and CSV, with active content rejected, which reduces but does not remove the risk. | Staff-level decision (blueprint section 10) |
| mTLS inside the cluster, and Kafka client authentication | Internal traffic is plain inside the cluster network at SDE-3, protected by NetworkPolicies only | Staff-level decision |
| Web application firewall | No WAF is in the stack. Rate limits and strict validation are the only edge controls. | Would need an open decision before adoption |
| Detection of tampered statements | Reconciliation, metadata checks and anomaly flags catch careless edits only. A consistent forgery may pass. | Human review remains the control; stated in the PRD risks |
| Backup encryption and external audit anchoring | Not specified before Staff | Staff-level decisions |
| Database superuser access | A DBA can bypass triggers and RLS. Hash-chain verification detects audit tampering after the fact. | Staff-level access-control review |

## Related ADRs

- [ADR-0002](../adr/0002-shared-schema-multi-tenancy.md): Shared-schema multi-tenancy
- [ADR-0010](../adr/0010-kafka-roles-node-publishes-python-computes.md): Kafka roles: Node publishes, Python computes
- [ADR-0011](../adr/0011-jwt-access-and-rotating-refresh-tokens.md): JWT access and rotating refresh tokens
