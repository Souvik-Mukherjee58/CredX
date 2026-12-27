# ADR-0021: Store outages return 503 SERVICE_UNAVAILABLE on business routes

## Status

Proposed (quality run of 2026-12-15; needs owner acceptance, see DECISIONS-PENDING item 21). Changes the note in [08 API architecture](../architecture/08-api-architecture.md) that 503 is "not used by business routes".

## Date

2026-12-15

## Context

08 reserves 503 for `/readyz`. Failure-mode analysis already says that when Redis is down, auth routes fail closed with 503. With PostgreSQL restarting, a request today gets 500 INTERNAL_ERROR, which tells the client nothing it can act on and pages on a non-bug. The quality run asks that a PostgreSQL restart mid-request ends in a retry or a clean 503.

## Decision

Map store connection failures to 503 SERVICE_UNAVAILABLE with a `Retry-After: 5` header and no internal detail: PostgreSQL connection errors (connection refused or reset, pool acquire timeout, admin shutdown `57P01`, cannot connect now `57P03`, a read-only server `25006`, as a standby is after a failover, and one out of disk, memory or connections `53100`, `53200`, `53300`), MongoDB connection failures, also while a document is being read, and, on public auth routes only, a Redis failure in the rate limiter (fail closed). On every other route a Redis failure in the rate limiter is logged as a warning and the request continues (fail open), as failure-mode analysis states. Nothing is retried inside the API: the transaction either committed or did not, and the client's Idempotency-Key makes a retry safe.

Code: `apps/api/src/http/middleware.js` (`toAppError`), `apps/api/src/http/rate-limit.js`, `apps/api/src/platform/db.js` (`isUnavailable`). Tests: `apps/api/tests/resilience/redis-down.test.js`, `apps/api/tests/resilience/postgres-restart.test.js`, `apps/api/tests/unit/unavailable.test.js`.

## Alternatives considered

- Retry inside the API: hides outages and risks a double write where no idempotency key was sent.
- Keep 500: clients cannot tell an outage from a bug.

## Advantages

Clients and load balancers get an honest, retryable status; 500 stays a bug signal.

## Disadvantages

One more error mapping to keep correct.

## Risks

A non-connection database error misclassified as 503 would hide a bug. Detection: the mapping lists exact error codes and is unit-tested; everything else stays 500.

## Consequences

08's error table row for 503 is updated to name business routes during store outages.

## Related requirements

NFR-REL-01, NFR-SEC-09

## Related open decisions

None
