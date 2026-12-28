# ADR-0022: PostgreSQL work has time limits, set apart for the API and the worker

## Status

Proposed (final-polish run of 2026-12-27; needs owner acceptance, see DECISIONS-PENDING item FP-2). Extends [ADR-0021](0021-store-outages-return-503.md).

## Date

2026-12-27

## Context

No statement, lock, idle-transaction or connect limit was set. A request behind a held row lock waited until its client gave up, and kept a pooled connection all that time, so one stuck transaction could take the whole pool.

## Decision

Set five limits per process as validated configuration ([12 Deployment architecture](../architecture/12-deployment-architecture.md) lists them): connect, wait for a pooled connection, one statement, one lock, and a transaction in which nothing runs. PostgreSQL enforces the last three, so it also rolls the work back.

- The API's limits are short, because a person is waiting. The wait for a connection (8 s) must stay under the web client's 30 s limit; configuration above 25 s is refused.
- The worker's limits allow its batch statements.
- Migrations and `scripts/verify-audit.js` connect without limits: cutting a migration or a long chain check halfway helps nobody.

A statement limit (`57014`), lock limit (`55P03`), deadlock (`40P01`), idle-transaction limit (`25P03`), connect limit or exhausted pool gives 503 with `Retry-After`. `credx_db_timeouts_total{kind}` counts each. In the stream consumer a statement limit, lock limit or deadlock is a failed attempt, not an outage, so an event that always times out reaches the dead letters instead of blocking the group.

PostgreSQL enforces its limits only while it can be reached. When a host dies or a firewall drops the flow, nothing closes the connection, and it would stay in the pool until TCP gives up, many minutes later. So the client closes a connection itself when nothing has arrived:

- PostgreSQL: 2 s after the statement limit, while a statement runs. An idle connection is not touched, and connections without limits are not either.
- MongoDB: 30 s (`MONGO_SOCKET_TIMEOUT_MS`), for each of the driver's two attempts. This stays under the web client's 180 s for a transfer.
- Redis: 5 s with a command outstanding, longer than the worker's blocking read of 1 s.

Code: `apps/api/src/platform/silent-connection.js`, `apps/api/src/platform/stores.js`, `apps/api/src/config/index.js`, `apps/api/src/platform/db.js`. Tests: `apps/api/tests/resilience/database-limits.test.js`, `apps/api/tests/resilience/silent-stores.test.js`.

## Alternatives considered

- Limits on the database roles (`ALTER ROLE ... SET`): invisible to the application, and the audit check shares the API's role.
- Only a limit in the API process: the statement would keep running, and keep its locks, after the request had failed.

## Advantages

A stuck lock costs one request a few seconds, not the whole pool.

## Disadvantages

Twelve more variables, each with a default.

## Risks

A legitimate statement slower than 10 s now fails. Detection: `credx_db_timeouts_total{kind="statement"}`.

## Consequences

A client may see 503 where it once waited. A write without an Idempotency-Key is safe to repeat after it, because the transaction was rolled back.

## Related requirements

NFR-REL-01, NFR-SEC-02

## Related open decisions

None
