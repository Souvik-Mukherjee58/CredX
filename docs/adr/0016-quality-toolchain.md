# ADR-0016: Quality toolchain for the 2026-12-15 quality run

## Status

Proposed (quality run of 2026-12-15; needs owner acceptance, see DECISIONS-PENDING item 15). Extends [ADR-0014](0014-test-tooling-vitest-playwright.md) and narrows [ADR-0015](0015-internal-helpers-for-unapproved-packages.md) for `react-hook-form`.

## Date

2026-12-15

## Context

The quality run asks for gates that the existing toolchain cannot measure: import cycles with madge, layer rules with dependency-cruiser, duplication with jscpd, property-based tests, mutation testing, component tests with mocked HTTP, a Prometheus metrics endpoint, load tests, and a classic-ML training package in Python. The dependency register lists `react-hook-form`, `@hookform/resolvers` (Mandated) and `@testing-library/react` (Approved support), but not the others. The register's rule is that anything not listed needs an ADR or an open decision.

## Decision

Propose the packages below, pinned exactly to the newest release published on or before 2026-12-01 (the 14-day rule), and record each in the dependency register with status "Proposed ADR-0016". They are test, lint or build tools except `react-hook-form`, `@hookform/resolvers` and `prom-client`, which run in production code.

| Package | Version | Licence | Use |
|---|---|---|---|
| madge | 8.0.0 | MIT | Import-cycle gate (`npm run check:cycles`). Its optional TypeScript peer is pointed at the repository's TypeScript with an npm `overrides` entry; there are no `.ts` files to parse |
| dependency-cruiser | 18.9.0 | MIT | Layer and module-boundary rules (`.dependency-cruiser.cjs`) |
| jscpd | 5.4.3 | MIT | Duplication gate under 1% |
| fast-check | 4.11.0 | MIT | Property-based tests for money, EMI, DTI and the state machine |
| @stryker-mutator/core, @stryker-mutator/vitest-runner | 10.1.1 | Apache-2.0 | Mutation testing with a break threshold |
| react-hook-form, @hookform/resolvers | 7.92.0, 7.0.10 | MIT | Web forms validated by the shared Zod schemas (replaces `apps/web/src/lib/forms.js` from ADR-0015) |
| @testing-library/react, @testing-library/user-event, @testing-library/jest-dom, jsdom, msw | 16.3.3, 14.6.13, 8.0.0, 31.0.1, 3.0.8 | MIT | Component tests with mocked HTTP |
| prom-client | newest release on or before the install date minus 14 days | Apache-2.0 | `/metrics` (RED per route, queue depth, outbox lag); OD-06d proposes it for SDE-3 |
| k6 (container image `grafana/k6`) | pinned tag | AGPL-3.0 (tool only, not linked or shipped) | Load tests in CI; OD-06c |
| ruff, mypy, pytest, mutmut, numpy, pandas, scikit-learn | pinned in `ml/requirements*.txt` | MIT / BSD | Offline training package `ml/`; scikit-learn, numpy, pandas and pytest are already Mandated |

LightGBM is not used: it is not in the register. The challenger model is scikit-learn's histogram gradient boosting, which is.

## Alternatives considered

- Extend `scripts/quality/architecture.js` for every rule: it already finds cycles and facade breaks, but layer rules, duplication and mutation scores would be new home-grown tools with no track record.
- Keep `apps/web/src/lib/forms.js`: it does not give typed field errors or resolver-based validation with the shared schemas.
- Wait for the owner before adding anything: the run is autonomous and every package is easy to remove (see Consequences).

## Advantages

Each gate is measured by a widely used tool, and its numbers can be reproduced by anyone with `npm ci`.

## Disadvantages

More development dependencies and a larger lock file; npm audit reports moderate advisories in transitive dependencies of the tools (none high, which is the CI gate).

## Risks

A tool release may change its scoring. Pins are exact and the 14-day rule applies to upgrades. If the owner rejects a package, the gate it powers is removed with it and recorded as a gap.

## Consequences

The register gains one row per package. CI runs madge, dependency-cruiser and jscpd in the static job, Stryker in a job on pushes to `main`, and k6 in the e2e job. Revisit when OD-06c, OD-06d and OD-17 are decided.

## Related requirements

NFR-MNT-01, NFR-ACC-01, NFR-FIN-02, NFR-OBS-01, NFR-PERF-01

## Related open decisions

OD-06c, OD-06d, OD-06g, OD-17
