# Remediation of the round-2 findings (after the PASS verdict)

| ID | Severity | Status | Change | Proof |
|---|---|---|---|---|
| QR2-F-01 | S2 | Fixed | Login reserves the attempt under a row lock before the password check; a locked account is refused without a real check; a correct password releases only its own reservation. Lockout logic moved to `apps/api/src/modules/identity/lockout.service.js` | `apps/api/tests/integration/session-edges.test.js`: "eight parallel reservations allow exactly five password checks and refuse three", the burst test and the release test |
| QR2-F-02 | S3 | Fixed | POST /users text names SENIOR_UNDERWRITER, PA-F-24 and DECISIONS-PENDING 16 | `docs/api/openapi.v1.json` |
| QR2-F-03 | S3 | Fixed | `location /api/` hides helmet's copies of the edge headers | `apps/web/nginx/default.conf` |
| QR2-F-04 | S3 | Fixed | The repository allow-list covers all of `apps/api/src`; the SQL scan matches any bare identifier called with a table-like string, with its own test | `.dependency-cruiser.cjs`, `apps/api/tests/unit/fitness.test.js` |
