# 12 Deployment architecture (A12)

This document specifies how CredX is built, packaged, configured, deployed, released, rolled back and backed up.

- **Delivery stack:** Docker, Docker Compose, Kubernetes (with kustomize through `kubectl`) and GitHub Actions. No other packaging, provisioning, GitOps or service-mesh tool is used unless proposed through an open decision.
- **Source:** derived from blueprint sections 5 and 11 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:** [05 System architecture](05-system-architecture.md), [11 Security architecture](11-security-architecture.md), [13 Testing strategy](13-testing-strategy.md), [Observability strategy](observability-strategy.md), [Dependency register](dependency-register.md).
- **ADRs:** [ADR-0001](../adr/0001-modular-monolith-plus-python-service.md), [ADR-0006](../adr/0006-python-intelligence-service-over-http.md), [ADR-0008](../adr/0008-bullmq-first-kafka-at-sde3-via-outbox.md).
- **Requirements:** NFR-PORT-01, NFR-SEC-02, NFR-SEC-05, NFR-REL-01, NFR-DR-01.

## Environments

| Environment | Purpose | Data | Deploy trigger | Approval |
|---|---|---|---|---|
| local | Development on one machine with `docker compose up` | Synthetic seed data only (obviously fake) | Developer | None |
| CI | Automated checks on every push and pull request | Fixtures created by tests, destroyed after the run | Push, pull request | None (results gate merging) |
| dev | Shared integration environment | Synthetic only | Merge to `main` | None (automatic) |
| staging | Release candidate, load tests (SDE-3), restore drills (Staff) | Synthetic only, including the 100k-application load set | Tag or manual promotion of a `main` SHA | One reviewer (GitHub protected environment) |
| prod | Lender use | Real lender data, the only environment that holds it | Manual promotion of a SHA already verified in staging | Two approvers (GitHub protected environment) |

Real borrower data never leaves prod. It is never copied into lower environments, CI or local machines (blueprint working assumptions).

## Container images

| Image | Contents | Entry points | Base |
|---|---|---|---|
| `credx-api` | `apps/api` and `packages/contracts`, production dependencies only | `node src/server.js` (API Deployment), `node src/worker.js` (worker Deployment), `node scripts/migrate.js` (migration Job) | Pinned Node LTS slim image, referenced by digest |
| `credx-web` | Static Vite build of `apps/web` served by nginx with the security headers in [11 Security architecture](11-security-architecture.md) | nginx | Build stage on pinned Node; runtime on pinned nginx, referenced by digest |
| `credx-intelligence` | `intelligence/` with locked Python dependencies and approved model artifacts mounted read-only (not baked in) | uvicorn (Proposed, OD-01) | Pinned Python 3.12 slim, referenced by digest |

**Image rules:**
- **Multi-stage builds:** build tools never reach the runtime image.
- **Non-root:** runtime images run as a non-root user with a read-only root filesystem where possible. A writable temporary directory is mounted as an emptyDir.
- **No secrets in layers:** no `.env`, keys or tokens in any image layer. Secrets arrive at runtime as environment variables from Kubernetes Secrets.
- **Tags:** every image is tagged with the full git SHA (and a human tag for releases), and pushed to GitHub Container Registry.
- **Image scanning:** not yet approved; it is a **known gap**, part of OD-16.
- **Web configuration:** the web bundle is configured at build time with `VITE_`-prefixed variables (API base path, build SHA, environment name). They are public by nature, so **no secret is ever placed in a `VITE_` variable**. The bundle is built once per SHA, and per-environment values come from same-origin routing, so one bundle can be promoted unchanged.

## Docker Compose (local and CI)

| Level | Services added | Notes |
|---|---|---|
| SDE-1 | web, api, postgres (16), mongo (7, single-node replica set so GridFS and transactions behave as in production), redis (7, AOF, `maxmemory-policy noeviction`) | Named volumes `pgdata`, `mongodata`, `redisdata` so data survives restarts (an SDE-1 gate check) |
| SDE-2 | worker, intelligence | The worker uses the api image with the worker command |
| SDE-3 | kafka (single broker, KRaft mode, 3 partitions per topic) plus a topic-init job; observability services only if approved under OD-06d | Kafka earlier if OD-03 decides so |

**Compose rules:**
- **Health checks:** every service has one (`pg_isready`, a Mongo ping, `redis-cli ping`, HTTP `/healthz` for api, worker and intelligence). Dependent services wait on `service_healthy`.
- **Configuration:** `.env.example` lists every variable with obviously fake placeholder values. The real `.env` is git-ignored.
- **Target:** `docker compose up` gives a working stack from a clean clone in under 10 minutes (NFR-PORT-01).

## Kubernetes design

| Element | Design |
|---|---|
| Namespaces | One per environment: `credx-dev`, `credx-staging`, `credx-prod` |
| Deployments | `web`, `api`, `worker`, `intelligence`; worker replicas can be split per queue group later |
| Services | ClusterIP for api, web and intelligence; nothing exposed except through the Ingress |
| Ingress | TLS termination; routes `/api/v1` to api and `/` to web. The ingress controller and certificate management are cluster add-ons under OD-16. |
| ConfigMaps and Secrets | Non-secret configuration in ConfigMaps. JWT keys, encryption master key, blind-index key, service token, database credentials and LMS integration settings in Secrets. |
| NetworkPolicies | Default deny. Ingress controller to web and api. **Only api and worker** reach intelligence, PostgreSQL, MongoDB, Redis and Kafka. Intelligence reaches Kafka (SDE-3) and nothing else. |
| Probes | Liveness `GET /healthz`: process alive, no dependency checks. Readiness `GET /readyz`: PostgreSQL, MongoDB and Redis reachable (and Kafka for the worker from SDE-3); returns 503 SERVICE_UNAVAILABLE otherwise, so the pod leaves the load balancer without restarting. |
| Resources (targets, tuned at SDE-3) | api: requests 1 vCPU and 1 GiB, limits 2 vCPU and 4 GiB (matching the NFR-PERF-01 pod size). worker: 1 vCPU and 1 GiB, limits 2 vCPU and 2 GiB. intelligence: 1 vCPU and 2 GiB, limits 2 vCPU and 4 GiB. web: 0.1 vCPU and 128 MiB. |
| Autoscaling | HPA on CPU for api and intelligence at SDE-3. Queue-depth autoscaling for the worker at Staff, which needs a metrics adapter (OD-16). |
| PodDisruptionBudgets | `minAvailable: 1` for api, worker and intelligence once replicas are at least 2 |
| Migrations | A Kubernetes Job using the api image and the migrator role runs before each rollout. The deploy waits for it to succeed; a failure stops the rollout. |
| Layout | `infra/k8s/base` plus `overlays/{dev,staging,prod}` applied with `kubectl apply -k` |
| Security context | `runAsNonRoot`, `readOnlyRootFilesystem` where possible, `allowPrivilegeEscalation: false`, all capabilities dropped |

**Data stores in production** are a Staff decision. Options:

| Option | For | Against |
|---|---|---|
| Managed services (cloud PostgreSQL, MongoDB-compatible service, Redis, Kafka) | Backups, failover and patching handled by the provider | Provider lock-in; region choice for data localisation; cost |
| StatefulSets in the cluster | Full control; same manifests everywhere | Backup, failover and upgrades are CredX's work |

## GitHub Actions

Each workflow declares a top-level `permissions:` block with the least privilege it needs. The default is `contents: read`; `packages: write` is granted only to the image push job, and deploy credentials only in deploy jobs. All third-party actions are pinned to commit SHAs.

| Workflow | Jobs | Trigger |
|---|---|---|
| `ci.yml` | install (`npm ci`), lint (ESLint, boundary lint OD-06g), docs check (`node scripts/docs/check-docs.js`), unit tests, integration tests against service containers (PostgreSQL, MongoDB, Redis; Kafka from SDE-3), build images, contract tests (OpenAPI and JSON Schemas), end-to-end tests (API journeys; browser tests through Playwright, OD-06b, from SDE-2), Pytest (from SDE-2) | Push, pull request |
| `security.yml` | `npm audit`, pip-audit (OD-06f), gitleaks (OD-06e) | Push, pull request, nightly |
| `deploy.yml` | Build and push images tagged with the SHA, run the migration Job, `kubectl apply -k infra/k8s/overlays/<env>`, wait for rollout, smoke test `/readyz` | Merge to `main` (dev); manual for staging and prod, through protected environments with required reviewers |

**Required status checks on `main`:** lint, docs check, unit, integration, contract, security (and end-to-end from SDE-2). Branch protection requires one review and a green run on the head commit.

## Release, rollback and configuration

- **Release:** a release is a git SHA that passed CI, was deployed to staging and was promoted. Release notes list requirement IDs and migrations.
- **Rollback:** redeploy the previous SHA with `deploy.yml`.
  - **Why it works:** migrations are expand-and-contract only ([07 Database architecture](07-database-architecture.md)), so the previous version keeps working against the newer schema.
  - **Contract migrations:** a migration that removes something ships only after the code that stopped using it has been deployed for at least one release.
- **Configuration:** 12-factor environment variables, parsed and validated by Zod at start-up. A process with a missing or invalid variable exits with a clear error and never starts half-configured (NFR-SEC-02). The configuration schema lives in `apps/api/src/config/`.

## Backup and restore (decided at Staff)

| Store | Options | Notes |
|---|---|---|
| PostgreSQL | `pg_dump` logical backups, plus continuous WAL archiving for point-in-time recovery | WAL archiving is needed to meet the RPO target of 15 minutes (NFR-DR-01) |
| MongoDB | `mongodump` (or managed snapshots) | GridFS files included; consistent with the Postgres backup time within the orphan-sweeper tolerance |
| Redis | Treated as rebuildable; no backup | Queued jobs are re-created from Postgres state by the stuck-job sweep |
| Kafka | Not backed up; facts are re-publishable from the outbox and Postgres | Replay window limited by topic retention |

**Restore drill:** the drill (Staff gate) restores PostgreSQL and MongoDB into staging and verifies the RPO (15 minutes) and RTO (4 hours) **targets** with timings, plus decryption with the restored keys.

## Health endpoints

| Endpoint | Behaviour |
|---|---|
| `GET /healthz` | Returns 200 `{ "status": "ok" }` if the process event loop responds. It checks no dependencies and returns no tenant data. Used for liveness. |
| `GET /readyz` | Checks PostgreSQL (`SELECT 1`), MongoDB (ping) and Redis (ping), each with a short timeout. Returns 200 with per-dependency status, or 503 SERVICE_UNAVAILABLE. Used for readiness. The worker's readiness also covers the queue connection. |
