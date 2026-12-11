# ADR-0014: Vitest, ajv and Playwright as the test toolchain

## Status

Proposed (autopilot run of 2026-12-11; see DECISIONS-PENDING).

## Date

2026-12-11

## Context

13 Testing strategy names Jest, @testing-library/react and jest-axe. The run's approved list names "vitest or jest", ajv, @playwright/test and @axe-core/playwright, and not @testing-library/react or jest-axe. The API and contracts are ES modules; Jest's ES module support is experimental.

## Decision

Use Vitest (with its own V8 coverage provider) for unit and integration tests, ajv for OpenAPI contract tests, and Playwright with axe for browser journeys and accessibility. Accessibility is checked on every screen of the gate journeys instead of in component tests.

Code and tests: `vitest.config.js` (coverage thresholds: 90% lines on `apps/api/src`, 100% on `money.js` and `finance.js`), `apps/api/tests/helpers/openapi.js` with `apps/api/tests/contract/*.test.js`, `apps/web/e2e/sde1-journey.spec.js`.

## Alternatives considered

- Jest with experimental ESM: more configuration, and the documents' other Jest companions are not approved.
- Zod-based contract fallback: weaker, since it does not test the OpenAPI document itself.

## Advantages

Native ESM, one runner for all JavaScript tests, contract tests against the real OpenAPI file, accessibility checked in a real browser.

## Disadvantages

No isolated React component tests; UI behaviour is covered only through browser journeys.

## Risks

Vitest projects share one database; integration files run serially (`fileParallelism: false`) to avoid interference.

## Consequences

Test titles keep requirement IDs; CI runs `vitest run --coverage` and Playwright in the e2e job.

## Related requirements

NFR-MNT-01, NFR-ACC-01, NFR-SEC-01

## Related open decisions

OD-06b, OD-17
