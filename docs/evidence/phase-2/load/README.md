# Load-test evidence (quality run 2.11)

Tool: k6 2.4.0 in the pinned `grafana/k6` image (`scripts/quality/load.js`), script `load-tests/credx.js`,
limits `load-tests/thresholds.json`. Commands: `npm run load:smoke` and `npm run load:strict` against the
running compose stack (`npm run stack:up`).

## What the test does

- `setup()` registers 4 synthetic organizations, each with a product and a borrower.
- `work` (one list of 25 applications and one create) runs at a constant arrival rate, round-robin over the 4 users.
- `login` runs one password login every 15 s.
- Smoke: 1 iteration/s for 15 s; fails on any error rate of 1 % or more.
- Strict: a 20 s warm-up scenario that is excluded from the thresholds, then a 60 s `steady` scenario at 6
  iterations/s (about 12 requests/s). It fails on errors, dropped iterations, or latency above the limits.

The rate is bounded by the API's own limits, which the test respects: 300 requests per user per minute (4 users at
6 iterations/s is 180 per user per minute), and 10 auth requests per IP per minute. Setup and logins use 8 auth
requests in a run, so a run must start at least 60 s after other auth traffic from the same IP. CI waits 61 s
before each run. Baseline run 1 below shows why: it started under 60 s after a smoke run, and one login got 429.

The NFR-PERF-01 target of 50 requests/s per pod (13 Testing strategy) is not measured here. With the default
limits, one load generator cannot create enough users to reach it without bypassing the rate limits, and
this test does not bypass them. It stays open for SDE-3 (several generator IPs or seeded users).

## Local baseline (2026-12-15)

Hardware: Docker Desktop on Windows 11, 16 logical CPUs and 16 GB given to Docker. The whole stack (api, worker,
web, PostgreSQL, MongoDB, Redis) and k6 share that machine. Files: `baseline-run-{1,2,3}.txt` (k6 output) and
`baseline-run-{1,2,3}-summary.json` (k6 summary export). Latencies are in ms, from the steady scenario only.

| Run | list p95 | list p99 | create p95 | create p99 | create max | login p95 | steady errors | requests/s (whole run) |
|---|---|---|---|---|---|---|---|---|
| 1 | 8.90 | 10.35 | 16.10 | 19.83 | 1573.86 | 190.45 | 0 % | 11.34 |
| 2 | 8.27 | 9.43 | 14.38 | 18.83 | 27.17 | 190.48 | 0 % | 11.32 |
| 3 | 7.74 | 9.24 | 13.07 | 19.79 | 1538.63 | 179.80 | 0 % | 11.57 |

Run 1 failed its login error-rate threshold. The cause was the 429 described above (API log at
15:31:57Z), not a slow or wrong response. Create has single outliers of about 1.5 s, which are below p99 and not
explained yet. Login is about 180-190 ms, which is the cost of the password hash, as designed.

## Thresholds

The latency limits in `thresholds.json` stay provisional (100000 ms) until the first strict run on a CI runner
on `main` is measured. Local numbers on a 16-CPU desktop do not predict a 4-vCPU runner. After that run, the
limits are set from the CI measurement and then only ever tightened. The error-rate and dropped-iteration limits
are enforced from the start.

## Incident: tokens in the first evidence commit (2026-12-15)

Commit a16bd3f stored the k6 summary exports as they came out of k6. They included `setup_data`, the synthetic
users' access tokens. The CI gitleaks job failed on it (run 49579898996). The tokens were for synthetic users on
the local stack, signed with a random key from `scripts/dev/make-env.js` that is not in the repository, and they
expired 15 minutes after issue. The next commit removed `setup_data` from the three files. `scripts/quality/load.js`
now strips it from every summary (unit-tested), and `.gitleaksignore` lists only the 12 fingerprints of that one
commit, because main's history is never rewritten. See DECISIONS-PENDING item 23.
