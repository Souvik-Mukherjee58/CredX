# ADR-0003: Money as integer minor units with decimal.js

## Status

Accepted

## Date

2026-12-08

## Context

JavaScript numbers are binary floats, and an EMI mismatch of one paisa breaks reconciliation (blueprint ADR-003).

## Decision

- **Database:** `BIGINT` minor units with a currency column.
- **JSON:** strings (`{ amountMinor: "50000000", currency: "INR" }`).
- **Calculations:** decimal.js for intermediate maths.
- **Rounding:** one policy, half-even to the minor unit with last-instalment adjustment, in one module (`money.js` in `packages/contracts`).
- **Python:** uses `decimal.Decimal` with the same rounding mode.

## Alternatives considered

- **`NUMERIC` with JavaScript strings everywhere:** slower, and easy to misuse in arithmetic.
- **JavaScript `BigInt` only:** cannot express fractional intermediate values such as interest before rounding.

## Advantages

Exact, fast, easy to reason about; golden tests are possible to the paisa.

## Disadvantages

Conversion boilerplate at the edges.

## Risks

A developer uses `Number()`, `parseFloat()` or `toFixed()` on money.

## Consequences

- **Guards:** a lint rule and tests guard money paths.
- **Coverage:** `money.js` needs 100% coverage.
- **Golden examples:** G1 to G3 are the first golden files.
- **Affected documents:** [Financial data architecture](../architecture/financial-data-architecture.md), [07 Database architecture](../architecture/07-database-architecture.md), [08 API architecture](../architecture/08-api-architecture.md), [13 Testing strategy](../architecture/13-testing-strategy.md).

## Related requirements

NFR-FIN-01, NFR-FIN-02, NFR-FIN-05, FR-FIN-01.

## Related open decisions

OD-05 (market and currency context).
