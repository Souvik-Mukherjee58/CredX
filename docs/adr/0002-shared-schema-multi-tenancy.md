# ADR-0002: Shared-schema multi-tenancy with layered enforcement

## Status

Accepted

## Date

2026-12-08

## Context

CredX serves many small and mid-size lenders. A cross-tenant data leak is the worst-case incident (blueprint ADR-002).

## Decision

A shared database and schema, with these protections:
- `organization_id` on every tenant row;
- composite unique keys and composite foreign keys;
- repository scoping through AsyncLocalStorage;
- row-level security from SDE-2;
- an automated isolation suite on every build.

The tenant comes only from the access token. Another tenant's resources return 404.

## Alternatives considered

- **Schema per tenant:** migrations multiply; pooling is error-prone.
- **Database per tenant:** operational cost per tenant; hard platform operations.

## Advantages

One migration path, efficient for many tenants, simple pooling, one backup procedure.

## Disadvantages

- **Noisy neighbours.**
- **Per-tenant restore** is a logical export, not a database restore.

## Risks

- **RLS misconfiguration.**
- **A pooled connection leaking `app.org_id`** between requests.

## Consequences

- **Pooled connections:** `SET LOCAL` only inside transactions, with a single-connection pool test.
- **Noisy neighbours:** a per-tenant job concurrency guard and rate limits.
- **Large tenants:** a dedicated tier is evaluated at Staff level.
- **Affected documents:** [Multi-tenancy](../architecture/multi-tenancy.md), [07 Database architecture](../architecture/07-database-architecture.md), [08 API architecture](../architecture/08-api-architecture.md), [Threat model](../security/threat-model.md).

## Related requirements

FR-ORG-01, NFR-SEC-01, FR-ORG-03.

## Related open decisions

OD-13 (users in several organizations).
