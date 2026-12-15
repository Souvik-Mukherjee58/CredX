# Remediation of the round-1 Phase 1 audit findings

Each finding of [audit-report.md](audit-report.md), what was done, and the test or file that shows it. Applied on 2026-12-15 before the round-2 audit.

| ID | Severity | Status | What changed | Proof |
|---|---|---|---|---|
| QR1-F-01 | S1 | Fixed | The redaction test asserts on the harness `PHONE` and its last 10 digits again, and the journey now includes a phone search | `apps/api/tests/security/hardening.test.js` |
| QR1-F-02 | S1 | Fixed | A login failure locks the user row (`SELECT ... FOR UPDATE`) and counts against the fresh value, so parallel failures are serialized | `identity.repository.js` `lockUser`; `auth.service.js` `recordFailure`; test "QR1-F-02 eight parallel wrong passwords lock the account" in `apps/api/tests/integration/session-edges.test.js`, which fails without the fix (checked by running it with the fix stashed) |
| QR1-F-03 | S1 | Fixed | nginx sends exactly the header list of 11 Security architecture (CSP with `object-src 'none'` and `upgrade-insecure-requests`, HSTS, COOP, and the rest); the API sends `Cache-Control: no-store` | `apps/web/nginx/default.conf`, `apps/api/src/app.js`; `apps/web/e2e/security.spec.js` (headers, and no token in localStorage, sessionStorage, IndexedDB or `document.cookie` after login) |
| QR1-F-04 | S2 | Fixed | ENGINEERING_STATUS rebuilt from the last good version with line-anchored edits; fixed findings marked; Phase 0 and Phase 1 rows added | `docs/ENGINEERING_STATUS.md` |
| QR1-F-05 | S2 | Fixed | FR-IAM-12 and the POST /auth/invitations and /users descriptions match the PA-F-24 grant table | `docs/product/04-requirements.md`, `docs/api/openapi.v1.json` |
| QR1-F-06 | S2 | Fixed | Pure document status machine from 06, tested over every (status, action) pair | `apps/api/src/modules/documents/document-status.js`, `apps/api/tests/unit/document-status.test.js` |
| QR1-F-07 | S2 | Owner decision | bcrypt versus argon2id is DECISIONS-PENDING item 1 (ADR-0013, Proposed). Not changed by this run | `docs/autopilot/DECISIONS-PENDING.md` |
| QR1-F-08 | S2 | Fixed | Journey screenshots regenerated on the current UI; the phone shown is `+910000000000` | `docs/evidence/sde-1/screenshots/`, `docs/evidence/sde-1/README.md` |
| QR1-F-09 | S2 | Fixed | dependency-cruiser allow-list: only `*.service.js`, `*.transitions.js` and `sessions.js` may import a repository (a planted `a.handlers.js` is now flagged); audit SQL moved to `audit.repository.js`; registration's `set_config` moved to `platform/db.js` `setTenant`; a source-scan fitness test fails on any table call, raw SQL or `now()` in module code outside repositories | `.dependency-cruiser.cjs`, `apps/api/src/modules/audit/`, `apps/api/tests/unit/fitness.test.js` |
| QR1-F-10 | S2 | Fixed | DELETE routes get the strict empty body; the endpoint matrix covers every non-GET route | `apps/api/src/http/router.js`, `apps/api/tests/security/endpoint-matrix.test.js` |
| QR1-F-11 | S3 | Fixed | The new role is checked (403) before the version (409) | `members.service.js` `loadTarget` |
| QR1-F-12 | S3 | Fixed | Citation points to `members.test.js` | `docs/architecture/authorization.md` |
| QR1-F-13 | S3 | Fixed | OpenAPI says 409 CONFLICT for an existing member | `docs/api/openapi.v1.json` |
| QR1-F-14 | S3 | Open debt | No timed clean-clone record yet | none |
| QR1-F-15 | S3 | Open debt | No separate `tests/db` suite; constraints are exercised through the API suites | none |
| QR1-F-16 | S3 | Open debt | Document upload stays an action with a file input, not a validated form | none |
| QR1-F-17 | S3 | Open debt | After-upload hooks: no hook exists at SDE-1; to be separated when the first hook is added | none |
| QR1-F-18 | S3 | Open debt | Moderate dev-only advisories tracked; image digests are an owner follow-up already listed in DECISIONS-PENDING | none |
| QR1-F-19 | S3 | Fixed | The earlier session's sde-1 evidence is labelled with its provenance | `docs/evidence/sde-1/README.md` |
