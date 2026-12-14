# Decisions pending the owner (SDE-1 and SDE-2 autopilot run, 2026-12-11)

Each entry gives the decision, the options, what the autopilot chose, why, and how to undo it.

| # | Decision | Options | Chosen | Why | How to undo |
|---|---|---|---|---|---|
| 1 | Password hashing: docs say argon2id; the run's approved list has bcrypt, not argon2 | (a) argon2id; (b) bcrypt | (b), recorded in ADR-0013 (Proposed) | Packages outside the approved list are forbidden in this run | Approve `argon2`, then follow ADR-0013 "Consequences" |
| 2 | Health endpoint paths | (a) `/healthz` and `/readyz` as documented; (b) `/health`, `/ready` | (a), implemented | The documents are the contract | Rename the routes and update 08 and 12 |
| 3 | When CI starts | (a) in CX-1.01, growing each step; (b) at CX-1.13 | (a): `.github/workflows/ci.yml` with static, integration, e2e and security jobs | Every push needs a CI result | Delete jobs from the workflow |
| 4 | Branch | (a) push to `sde-1`, fast-forward `main` only when green; (b) push to `main` | **Decided by the owner on 2026-12-15: (b).** `main` is the only working branch; no other branches and no pull requests. `main` was fast-forwarded to `sde-1` (3c900c3, CI run 49362370854 green). Every later commit goes straight to `main`, linear, never force-pushed; every local check runs before each push | Owner decision in the 2026-12-15 quality run prompt | Owner task: delete the `sde-1` and `autopilot` branches when ready |
| 5 | Dependency versions | Newest release at least 14 days old on 2026-12-11 (published on or before 2026-11-27), checked with `npm view <pkg> time` | Pinned exactly (list below) | Owner rule | Edit the pins in the package.json files |
| 6 | Packages the dependency register approves but the run's list omits (decimal.js, uuid, multer, cors, pino-http, express-rate-limit, rate-limit-redis, react-hook-form, eslint-plugin-boundaries, jest-axe, @testing-library/react) | (a) install them; (b) internal helpers | (b), recorded in ADR-0015 and ADR-0014 | The run's list says to use a helper instead | Approve a package and swap it in behind the same function |
| 7 | Packages added that the run's list does not name explicitly but the documented stack needs: eslint, @eslint/js, globals, prettier (lint and format), typescript 6.0.3 (used only as the JSDoc checkJs checker; no .ts files), @vitest/coverage-v8 (Vitest's coverage provider), @tailwindcss/vite (Tailwind integration, OD-17 item 1), and `@types/*` typings for approved packages | (a) add; (b) drop the lint, format, typecheck and coverage gates | (a) | The quality bar requires these gates | Remove a package and its CI step |
| 8 | Test runner Vitest instead of Jest | Both are on the run's list | Vitest, ADR-0014 | Native ES modules | Port tests to Jest |
| 9 | Breached-password list | The blueprint asks for a top-100k list; nothing may be downloaded from outside package registries | A hand-written starter list of 40 common long passwords (`apps/api/src/platform/breached-passwords.txt`) | Network rule | **Needs user:** supply a licensed list file |
| 10 | gitleaks false positive in Phase A history (07 doc row about `dek_wrapped`, commit c23e15c) | (a) ignore that one fingerprint; (b) rewrite history | (a), `.gitleaksignore` with one reviewed entry | History rewriting is forbidden | Delete the entry |
| 11 | Body injection of a foreign product id on application create | 06 says a missing product is 422; multi-tenancy says a foreign id in a body is 404 | 404 for an unknown or foreign product id | Isolation rule wins (S0 area) | Change `requireProduct` handling in loan-applications |
| 12 | Phase A gate audit independence | The round-4 audit (PASS, 0 S0/S1) ran as a subagent, not a fresh session as engineering-gates.md requires | Recorded the PASS with this caveat and continued | Autopilot cannot open a new session | **Needs user:** re-run CX-A.07 in a fresh session, or accept the subagent audit with a dated note |
| 13 | Last-owner rule (FR-ORG-05) | The grant table plus the no-self-change rule make the last owner unreachable through the API | Kept the service check as defence in depth; the test asserts the reachable paths (422 self, 403 non-owner) | Behaviour matches the documents | None needed |
| 14 | Timestamps | `created_at` defaults truncated to milliseconds so cursors round-trip through JavaScript Dates | Edited the not-yet-deployed SDE-1 migrations | Fixes a pagination repeat found by a test | Use text cursors and revert the defaults |

## Pinned versions (npm view, 2026-12-11; each released on or before 2026-11-27)

Runtime: express 5.3.0, helmet 8.3.0, pino 10.4.0, pg 8.23.1, knex 3.3.0, mongodb 7.9.1, ioredis 6.1.0, zod 4.6.7, bcrypt 6.0.0, jsonwebtoken 9.0.3, cookie-parser 1.4.7, react 19.3.1, react-dom 19.3.1, react-router 8.5.3, @tanstack/react-query 5.108.4.

Build and test: vite 8.4.0, @vitejs/plugin-react 6.3.0, tailwindcss 4.3.5, @tailwindcss/vite 4.3.5, vitest 5.1.2, @vitest/coverage-v8 5.1.2, supertest 7.3.2, ajv 8.20.0, @playwright/test 1.65.1, @axe-core/playwright 4.14.1, eslint 10.16.0, @eslint/js 10.0.1, globals 17.14.0, prettier 3.10.1, typescript 6.0.3 (JSDoc checker only, no .ts files), @types/node 22.20.7, @types/express 5.0.6, @types/pg 8.23.1, @types/jsonwebtoken 9.0.10, @types/bcrypt 6.0.0, @types/cookie-parser 1.4.10, @types/supertest 7.2.1.

Images: postgres:16.11-alpine, mongo:7.0.28, redis:7.4.7-alpine, node:22.23.0-bookworm-slim, nginxinc/nginx-unprivileged:1.28.0-alpine, ghcr.io/gitleaks/gitleaks:v8.28.0. Image digests are not pinned yet (12 asks for digests): needs a follow-up.
