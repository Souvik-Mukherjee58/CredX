# ADR-0012: knex query builder, no ORM

## Status

Accepted

## Date

2026-12-08

## Context

CredX's data access must:
- scope every query by tenant;
- set `SET LOCAL app.org_id` inside transactions;
- use composite keys, CHECK constraints, partial indexes, triggers and row-level security;
- pass explicit transactions between modules.

The blueprint register names `pg` and `knex` as approved, with no ORM.

## Decision

- **Data access:** knex as a query builder and migration runner over `pg`, in each module's repository layer.
- **Mapping:** repositories map rows to domain models by hand.
- **Migrations:** knex migrations, forward-only in production.

## Alternatives considered

- **A full ORM (for example Sequelize or Prisma):** hides SQL, has its own schema or code generation, and makes RLS, composite foreign keys and per-transaction settings harder to control.
- **Raw `pg` only:** no migration runner and more string building.

## Advantages

- **Explicit SQL:** easy to review for tenant scoping.
- **Full database features:** every PostgreSQL feature is available.
- **One tool for queries and migrations.**

## Disadvantages

More mapping code; no automatic relations.

## Risks

Inconsistent repository patterns between modules. Mitigated by "follow the borrowers module" conventions and the repository scan test.

## Consequences

- **Migrations:** live in `apps/api/migrations` and are tested in CI.
- **Scoping:** the repository base helper injects the tenant.
- **Affected documents:** [07 Database architecture](../architecture/07-database-architecture.md), [Multi-tenancy](../architecture/multi-tenancy.md), [Dependency register](../architecture/dependency-register.md).

## Related requirements

FR-ORG-01, NFR-SEC-01, NFR-MNT-01.

## Related open decisions

None.
