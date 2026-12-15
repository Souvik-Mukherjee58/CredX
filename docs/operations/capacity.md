# Capacity note

What one API process has been measured to carry, what limits throughput, and what is still unmeasured. Numbers come
only from the [load evidence](../evidence/phase-2/load/README.md). The test is `load-tests/credx.js` (k6 2.4.0).

- **Related documents:** [SLOs](slo.md), [12 Deployment architecture](../architecture/12-deployment-architecture.md),
  [13 Testing strategy](../architecture/13-testing-strategy.md).
- **Requirements:** NFR-PERF-01.

## Measured

| Setting | Value |
|---|---|
| Load | 6 iterations/s (one list of 25 applications plus one create), about 12 requests/s, for 60 s after a 20 s warm-up; one password login every 15 s |
| Users | 4 synthetic organizations, one user each, round-robin |
| Stack | One API process, one worker, PostgreSQL 16, MongoDB 7, Redis 7 in Docker Compose |
| CI runner (ubuntu-24.04, run 49607536713) | list p95 5.41 ms, create p95 8.11 ms, login p95 221.11 ms, 0 % errors, 0 dropped iterations |
| Local (16 logical CPUs, 16 GB for Docker; 3 runs) | list p95 7.74 to 8.90 ms, create p95 13.07 to 16.10 ms, login p95 179.80 to 190.48 ms |

At this load, latency is a small fraction of the SLO targets (read p95 under 200 ms, write p95 under 400 ms).

## What limits throughput

1. **Rate limits, by design.** A user may make 300 requests per minute. One load generator is one IP, and an IP may
   make 10 auth requests per minute, which caps how many users one generator can create. With 4 users the test cannot
   exceed about 20 requests/s without bypassing the limits, and it does not bypass them.
2. **Password hashing.** Login costs about 180 to 220 ms of CPU (bcrypt, cost 12, ADR-0013). Logins, not reads,
   are the first CPU limit for a login-heavy workload.
3. **Database pool.** The API's PostgreSQL pool has 10 connections (`createDb`). Each business request holds one connection for its
   transaction, so concurrent requests above 10 queue for a connection.

## Not yet measured

- The NFR-PERF-01 target of 50 requests/s per pod for 15 minutes. This needs several generator IPs or users seeded
  through invitations, and a steady stage of 15 minutes. It is open for SDE-3.
- Statement processing (NFR-PERF-02) and PD inference (NFR-PERF-03). Scoring is pure Node now; each score records
  its `latency_ms`, but the scoring route has not been load-tested.
- Behaviour beyond one API process (no deployment exists in this run).

## Sizing guidance until then

Start with 2 API replicas (12 Deployment architecture: 1 to 2 vCPU each) and size the PostgreSQL connection limit to
at least 10 per replica plus the worker and migrations. Revisit after the 50 requests/s test.
