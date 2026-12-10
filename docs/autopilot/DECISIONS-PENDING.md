# Decisions pending the owner (SDE-1 and SDE-2 autopilot run, 2026-12-11)

Each entry gives the decision, the options, what the autopilot chose, why, and how to undo it.

| # | Decision | Options | Chosen | Why | How to undo |
|---|---|---|---|---|---|
| 1 | Password hashing: the SDE-1 master prompt says bcrypt; NFR-SEC-03, ADR-0011 and the dependency register say argon2id | (a) argon2id, as documented; (b) bcrypt, which needs an ADR superseding ADR-0011 | (a), not yet implemented | Master-prompt rule 7: when a doc and the code disagree, the code follows the doc unless an ADR changes it | Write an ADR choosing bcrypt, then swap the package in CX-1.06 |
| 2 | Health endpoint paths: the prompt says `/health` and `/ready`; 08 and 12 say `/healthz` and `/readyz` | (a) the documented paths; (b) the prompt's paths, which needs doc changes | (a), not yet implemented | Rule 7, as above | Rename the routes and update 08 and 12 |
| 3 | When CI starts: the roadmap puts it in CX-1.13; rule 8 needs green CI before every step | (a) a minimal workflow in CX-1.01, growing with each step; (b) wait for CX-1.13 | (a), not yet implemented | Rule 8 cannot be met otherwise | Remove the early workflow |
| 4 | Branch: pushes go to `sde-1`, not `main` | (a) `sde-1`, with `main` fast-forwarded only when CI is green; (b) push to `main` directly | (a) | Keeps `main` green, as the master prompt requires | Merge `sde-1` into `main` |
| 5 | Dependency versions | The latest versions were looked up with `npm view` on 2026-12-11 (list below). The "released at least 14 days ago" check was **not done**; it needs `npm view <pkg> time` per version. | None pinned yet | Stopped before any install | Not applicable |
| 6 | Packages outside the SDE-2 pre-approved list that the documented stack names: `jest-axe`, `@testing-library/react`, `eslint-plugin-boundaries`, `multer`, `decimal.js`, `uuid`, `argon2`, `@tailwindcss/vite` | (a) use them, since the dependency register approves them; (b) internal helpers | Undecided; needs the owner | The SDE-2 prompt's allow-list is narrower than the register | Not applicable |

## Versions looked up (npm view, 2026-12-11)

express 5.3.0, helmet 9.0.0, cors 2.8.6, pino 10.4.0, pino-http 11.0.0, pg 8.23.1, knex 3.3.0, mongodb 7.10.0, ioredis 6.1.1, express-rate-limit 8.7.6, rate-limit-redis 6.0.2, zod 4.6.7, argon2 0.45.2, jsonwebtoken 9.0.3, decimal.js 10.6.0, uuid 14.0.3, multer 2.5.0, jest 30.5.2, supertest 7.3.2, eslint 10.16.0, @eslint/js 10.0.1, prettier 3.10.2, react 19.3.1, react-dom 19.3.1, vite 8.4.2, react-router 8.5.4, @tanstack/react-query 5.108.7, react-hook-form 7.93.0, @hookform/resolvers 7.0.13, tailwindcss 4.3.5, @testing-library/react 16.3.3, jest-axe 11.0.0, @playwright/test 1.66.0, ajv 8.20.0, eslint-plugin-boundaries 7.4.5, @vitejs/plugin-react 6.3.1, @tailwindcss/vite 4.3.5, @axe-core/playwright 4.14.1, jest-environment-jsdom 30.5.2, globals 17.15.0.
