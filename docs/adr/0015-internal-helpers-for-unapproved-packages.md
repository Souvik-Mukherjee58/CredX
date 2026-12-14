# ADR-0015: Internal helpers instead of packages outside the approved list

## Status

Proposed (autopilot run of 2026-12-11; see DECISIONS-PENDING item 6).

## Date

2026-12-11

## Context

The dependency register approves `decimal.js`, `uuid`, `multer`, `cors`, `pino-http`, `express-rate-limit`, `rate-limit-redis`, `react-hook-form` and `eslint-plugin-boundaries`. The run's pre-approved list does not include them, and says to use the standard library or a small internal helper instead.

## Decision

Replace each with a small, tested helper:

| Package | Helper | Test |
|---|---|---|
| decimal.js | Exact BigInt rationals with half-even rounding (`packages/contracts/src/money.js`, `finance.js`) | `packages/contracts/tests/finance.test.js` (G1 to G3, D1 to D4) |
| uuid | UUIDv7 on `node:crypto` (`apps/api/src/platform/ids.js`) | `apps/api/tests/unit/platform.test.js` |
| multer | Bounded multipart reader (`apps/api/src/modules/documents/multipart.js`) | `platform.test.js`, `lending.test.js` |
| cors | Allow-list middleware (`apps/api/src/app.js`) | `apps/api/tests/integration/platform.test.js` |
| pino-http | Request logger (`apps/api/src/http/middleware.js`) | `apps/api/tests/security/hardening.test.js` (redaction) |
| express-rate-limit, rate-limit-redis | Redis fixed-window limiter (`middleware.js`) | `hardening.test.js` (rate-limit order) |
| react-hook-form | Replaced on 2026-12-15 by react-hook-form with `@hookform/resolvers` (ADR-0016): `apps/web/src/hooks/useZodForm.js` | `apps/web/tests/*.test.jsx`, `apps/web/tests/schema-parity.test.js` |
| eslint-plugin-boundaries | `scripts/quality/architecture.js` (facades, cycles, file size) | `scripts/quality/tests/architecture.test.js` |

## Alternatives considered

Install the register's packages: rejected for this run by the owner's list. Stop and wait: not possible on autopilot.

## Advantages

Fewer dependencies; money maths is exact rational arithmetic rather than 40-digit decimals.

## Disadvantages

More code to own: the multipart reader buffers a whole upload (at most 20 MB) instead of streaming.

## Risks

A helper may miss an edge case a mature package handles (multipart encodings, CORS details). The listed tests are the guard; the multipart reader is limited to one file field.

## Consequences

If the owner approves the register's packages, each helper can be swapped behind the same function signature.

## Related requirements

NFR-FIN-01, NFR-FIN-02, FR-DOC-01, NFR-MNT-01, NFR-SEC-11

## Related open decisions

OD-06g, OD-17
