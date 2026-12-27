# CredX

Multi-tenant credit underwriting platform: an Express modular monolith (`apps/api`), a React web app (`apps/web`) and shared contracts (`packages/contracts`). Design documents live in [docs/](docs/README.md); progress is in [docs/ENGINEERING_STATUS.md](docs/ENGINEERING_STATUS.md).

## Run from a clean clone

Needs Node.js 22 and Docker with Compose.

```sh
npm ci
npm run env:local          # writes infra/compose/.env with freshly generated local keys
npm run stack:up           # postgres, mongo, redis, migrations, api, worker, web (health-checked, non-root)
```

Open http://localhost:8080 and register an organization. The API is also on http://localhost:3000 (`/healthz`, `/readyz`).

## Develop and test

```sh
npm run dev:infra          # only the data stores
npm run lint && npm run format:check && npm run typecheck && npm run check:arch && npm run docs:check
npm run test:unit && npm run test:web
npm run test:integration   # needs dev:infra; migrates the credx_test database first
npx vitest run --coverage  # thresholds: 95% lines on apps/api/src, 100% on money and finance helpers
npx playwright install chromium                        # once
npx playwright test -c apps/web/playwright.config.js   # browser journey against the running stack
node scripts/quality/persistence-check.js              # data survives a container restart
```

## Layout

| Path | What |
|---|---|
| `apps/api/src/modules/*` | Domain modules; each exposes only `index.js` |
| `apps/api/migrations` | knex migrations (expand-only) |
| `apps/api/tests` | unit, integration, security (isolation, roles, redaction), contract (OpenAPI with ajv), journeys, resilience (stores that fail), multiprocess |
| `apps/web` | Vite React app, nginx config, Playwright e2e |
| `packages/contracts` | Money, EMI and DTI maths, permissions, Zod schemas, error codes |
| `infra/compose` | Docker Compose stack |
| `scripts/quality` | Architecture checker, persistence check |
