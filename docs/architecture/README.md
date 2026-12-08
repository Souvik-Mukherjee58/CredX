# Architecture documents

This folder holds the CredX architecture documents derived from the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md): system and deployment architecture, the domain model, databases, the API, ML and NLP, and security.

- **Filled by:** Phase A prompts CX-A.03 to CX-A.06. Each prompt records here which file it adds.
- **Diagrams:** go in fenced `mermaid` blocks, which the docs checker validates. Each diagram has one explanatory sentence under it.

| Document | Contents | Added by | Status |
|---|---|---|---|
| [05-system-architecture.md](05-system-architecture.md) | A5: system context, containers, process model, interactions, module boundaries, extraction criteria | CX-A.03 | Draft |
| [06-domain-model.md](06-domain-model.md) | A6: module catalogue, aggregates, value objects, seven state machines, domain events, decision authority | CX-A.03 | Draft |
| [07-database-architecture.md](07-database-architecture.md) | A7: store ownership, PostgreSQL conventions, SDE-1 table specifications, later tables, ERDs, MongoDB, Redis, cross-store consistency, RLS plan, migrations, hot queries | CX-A.03 | Draft |
| [financial-data-architecture.md](financial-data-architecture.md) | Money, currency, rounding policy with golden examples, ratios, dates, immutability, idempotency, reconciliation, provenance | CX-A.03 | Draft |
| [data-processing-architecture.md](data-processing-architecture.md) | Statement pipeline, extraction rules, transaction NLP, profile formulas, BullMQ queue catalogue, per-tenant guard, crash safety | CX-A.04 | Draft |
| [09-ml-architecture.md](09-ml-architecture.md) | A9: synthetic data, labels and splits, features, model catalogue, evaluation, fairness, explainability, lifecycle, serving | CX-A.04 | Draft |
| [10-event-architecture.md](10-event-architecture.md) | A10: Kafka usage rules, envelope, topic catalogue, outbox, consumers, delivery semantics, replay | CX-A.04 | Draft |
| [11-security-architecture.md](11-security-architecture.md) | A11: overview, controls catalogue, secure SDLC, browser security, uploads, secrets, security testing | CX-A.05 | Draft |
| [authentication.md](authentication.md) | Authentication flows, hashing, tokens, CSRF, lockout, MFA, role version | CX-A.05 | Draft |
| [authorization.md](authorization.md) | Permission catalogue, roles, authority limits, maker-checker, enforcement, PII unmasking, break-glass | CX-A.05 | Draft |
| [multi-tenancy.md](multi-tenancy.md) | Isolation layers, stores and channels, isolation suite, tenant lifecycle | CX-A.05 | Draft |
| [12-deployment-architecture.md](12-deployment-architecture.md) | A12: environments, images, Compose, Kubernetes, GitHub Actions, release and rollback, backups, health endpoints | CX-A.06 | Draft |
| [13-testing-strategy.md](13-testing-strategy.md) | A13: test types, conventions, mandatory suites, coverage, flaky tests, load plan, NFR verification | CX-A.06 | Draft |
| [observability-strategy.md](observability-strategy.md) | Logs, metrics, traces, SLIs and SLOs, dashboards, audit versus logs | CX-A.06 | Draft |
| [failure-mode-analysis.md](failure-mode-analysis.md) | Failure modes per component with detection and recovery | CX-A.06 | Draft |
| [dependency-register.md](dependency-register.md) | Every package, runtime and tool with status and open decision | CX-A.06 | Draft |
| [08-api-architecture.md](08-api-architecture.md) | A8: conventions, middleware pipeline, error model, pagination, idempotency, versioning, rate limits, endpoint catalogue, internal API | CX-A.03 | Draft |

The threat model and privacy documents are in [../security/](../security/threat-model.md). The model card template is [../model-cards/0000-template.md](../model-cards/0000-template.md). The machine-readable API draft is [../api/openapi.v1.json](../api/openapi.v1.json).
