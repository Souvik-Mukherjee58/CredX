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
- Behaviour beyond three API processes on one host.

## Several processes (finish run, task 8)

> The conclusions of this section and the next about scaling are corrected in
> [What really limits several processes](#what-really-limits-several-processes-last-gaps-run).

**Method.** The compose stack with `infra/compose/docker-compose.scale.yml`, `--scale api=N --scale worker=2`, and a
measurement-only override that raises the rate limits (one k6 generator is one IP; never committed). k6 capacity
mode (`load-tests/credx.js`, connections spread over the replicas through Docker DNS), 40 tenants, 10 s warm-up and
40 s steady per step. One iteration is one list and one create. Completed iterations/s are steady-stage iterations
divided by 40 s. Host: 16 logical CPUs, 16 GB for Docker Desktop; k6 runs on the same host. 2026-12-26.

| API processes | Offered (it/s) | Completed (it/s) | p95 list / p99 list (ms) | p95 create / p99 create (ms) | Errors | Dropped |
|---|---|---|---|---|---|---|
| 1 | 150 | 139.0 | 1791 / 1904 | 1823 / 1919 | 0 | 442 |
| 1 | 250 | 134.1 | 2774 / 2838 | 2803 / 2868 | 0 | 4636 |
| 1 | 350 | 136.7 | 2620 / 2724 | 2633 / 2751 | 0 | 8532 |
| 2 | 150 | 144.3 | 930 / 1171 | 964 / 1186 | 0 | 228 |
| 2 | 250 | 200.9 | 1834 / 2022 | 1922 / 2085 | 0 | 1965 |
| 2 | 350 | 195.8 | 1976 / 2433 | 2089 / 2482 | 0 | 6170 |
| 3 | 150 | 149.9 | 70 / 116 | 136 / 214 | 0 | 4 |
| 3 | 250 | 213.7 | 1719 / 1832 | 1816 / 1903 | 0 | 1454 |
| 3 | 350 | 202.8 | 1743 / 2063 | 1819 / 2137 | 0 | 5890 |

**Scaling.** The plateau rises from about 136 it/s (one process) to about 198 (two, +46 %) and about 208 (three,
+5 % over two). Scaling is poor beyond two processes.

**The next bottleneck, with evidence** (3 processes, 250 it/s offered, deltas of each process's own /metrics over the run):
- Load was even: about 13 300 pool acquires per process.
- A request waited on average 0.41 s for one of its process's 10 pooled connections (`credx_db_pool_acquire_seconds`),
  in all three processes alike. That wait is most of the p95.
- Not locks: no lock waits sampled in `pg_locks`; the audit chain head took 6.7 ms on average.
- Not the event loop or the host: event-loop lag p99 about 21 ms; API containers at 105 to 135 % CPU, PostgreSQL about
  210 %, the host far from its 16 CPUs.
- PostgreSQL sessions are mostly `idle in transaction`: a connection is held across a request's statements (5 for a
  list, 14 for a create) and waits on the client between them. Per connection, statements went from about 190/s (two
  processes, 20 connections) to about 137/s (three, 30): each statement round trip got slower as connections were
  added, while PostgreSQL CPU rose from about 160 % to 210 %.

So the next limit is statement round trips with a pooled connection held for each request's whole transaction, as
PostgreSQL slows under more concurrent connections. Adding processes adds connections, not throughput. The levers are
fewer statements per request (the create path), a pool size matched to PostgreSQL (decision 57), and measuring on
separate hosts (the generator, the API processes and PostgreSQL share one machine here).

## Fewer statements per request (final-polish run)

Statements per request, `BEGIN`, tenant setting and `COMMIT` included. State-changing requests carry an
`Idempotency-Key`. `apps/api/tests/integration/round-trips.test.js` holds each at its new number.

| Request | Before | After |
|---|---|---|
| List applications | 5 | 5 |
| Read the case queue | 6 | 6 |
| Create an application | 19 | 13 |
| Submit | 19 | 14 |
| Assess | 48 | 36 |
| Claim a case | 18 | 13 |
| Decide | 28 | 19 |

What went: the idempotency lookup's own transaction (four statements, now one outside any transaction), one of three
statements per audit event, the savepoint around the application insert, and second reads of rows the same transaction
had already locked. Row-level security, the lock order, the audit chain and idempotency are unchanged.

**The same capacity test before (74a931d) and after, same machine, 2026-12-27.** Method as above; 250 it/s offered;
three pairs, the second and third interleaved.

| API processes | Completed before (it/s) | Completed after (it/s) | Mean wait for a connection, before / after (s) |
|---|---|---|---|
| 1 | 153.0, 155.1, 119.5 | 160.8, 164.0, 134.4 | 0.77, 0.74, 0.98 / 0.71, 0.70, 0.90 |
| 2 | 229.3, 216.7, 223.4 | 236.8, 210.9, 225.0 | 0.30, 0.42, 0.24 / 0.27, 0.45, 0.27 |

One process completed 5 to 12 % more in every pair. **Two processes show no gain:** 223 it/s on average before, 224
after. At 150 it/s with one process, one pair gave 146.7 before and 144.6 after, so no gain either. A create without a
key, which this test sends, went from 14 to 11 statements and a list did not change, so an iteration went from 19 to 16.
The wait for a connection stays the limit; the next lever is still decision 57.

**The same tests before (f77f7a3) and after access tokens were bound to their session, same machine, 2026-12-27.** One
API process, three interleaved pairs; every service on its own CPUs (PostgreSQL 4, k6 2, the API 2). The access check
reads one more row in the same statement, so an iteration has as many statements as before.

| Test | Before | After |
|---|---|---|
| Capacity, 250 it/s offered: completed (it/s) | 134.7, 129.5, 134.1 | 140.2, 137.3, 128.0 |
| The same: p95 of a list (ms) | 2654, 2918, 3484 | 2997, 3038, 3251 |
| 80 it/s offered: p95 of a list (ms) | 15.5, 174.4, 50.5 | 295.5, 22.1, 24.4 |
| 80 it/s offered: p95 of a create (ms) | 29.0, 197.1, 67.4 | 278.7, 41.3, 45.7 |
| `load:strict`: p95 of list / create / login (ms) | 19.7 / 31.2 / 362, 13.1 / 30.9 / 376 | 17.9 / 33.6 / 342, 19.8 / 34.9 / 389 |

No request failed. The mean completed is 132.8 before and 135.2 after: no difference that these runs can show. The two
slow runs at 80 it/s, one on each side, had other work on the machine.

**Query plans** were read with 100 tenants, 990,000 applications, 890,000 cases, 3 million history rows and 2 million
outbox rows, as the API role, for the largest tenant (100,000 applications). Two plans needed an index
(migration `20261228000005`):

| Query | Before (ms) | After (ms) |
|---|---|---|
| Case queue, all statuses | 40.8 | 0.15 |
| My cases, all statuses | 52.9 | 0.18 |
| Case queue, open statuses | 9.1 | 0.60 |
| Oldest unclaimed case, read by every `/metrics` scrape | 170 | 1.2 |

The others were left alone: the application lists and history take under 0.3 ms, the borrower search 4 ms, my open cases
5 to 14 ms, the dashboard counts 8 and 25 ms, and the dead-letter count 9 ms. Putting events back after Redis lost its data takes 2.4 s
and runs only then.

## What really limits several processes (last-gaps run)

**The limit is the CPU of each API process.** One process fills one event loop (about 110 % of a CPU) at every process
count, while PostgreSQL, k6 and Redis have CPU to spare. Throughput therefore grows with the number of processes. The two
sections above said otherwise, because their load was too small: at 250 it/s offered, two processes are never full. The
build of the earlier run (74a931d), measured again with 500 it/s offered, completes 106, 230 and 340 it/s with one, two
and three processes (one run each).

**Method.** `load-tests/credx.js` in capacity mode, 40 tenants, 10 s warm-up, 20 s steady; one iteration is a list and
a create. Counters are read at the start and end of 13 s inside the steady part: CPU from the cgroup of each container,
connection times from `pg_stat_database`, statements from `pg_stat_statements`, waits from 52 samples of
`pg_stat_activity`. Three rounds, the builds before (8193d86) and after in turn, from one empty database.

**Hardware and shares.** AMD Ryzen 7 8840HS, 8 cores and 16 threads, 32 GB; Docker Desktop on Windows 11 with 16 CPUs
and 16 GB. Fixed and separate, with the `cpuset` of Docker: PostgreSQL CPUs 0 to 3, k6 4 and 5, Redis, MongoDB and the
worker 6 and 7, each API process a pair of its own from 8 to 15. Docker Desktop is a virtual machine, so Windows still
decides which real core runs a CPU. The shares are not what makes it scale: without them, one, two and three processes
complete 126, 286 and 359 it/s on average, against 129, 288 and 387 with them.

| API processes | Offered (it/s) | Completed before | Completed after | Mean | p95 list / create before (ms) | p95 list / create after (ms) |
|---|---|---|---|---|---|---|
| 1 | 500 | 96.3, 126.2, 125.3 | 137.1, 145.4, 142.0 | 116 → 142 | 6098 / 4367, 3746 / 3120, 3745 / 3626 | 3945 / 2876, 3543 / 2835, 4004 / 2483 |
| 2 | 500 | 295.8, 222.2, 212.6 | 345.8, 330.8, 321.4 | 244 → 333 | 1485 / 1480, 1883 / 1933, 2010 / 1943 | 1233 / 1240, 1392 / 1328, 1501 / 1484 |
| 3 | 500 | 391.8, 390.4, 389.4 | 432.1, 457.6, 415.5 | 391 → 435 | 908 / 932, 1126 / 1157, 990 / 1094 | 1091 / 1121, 811 / 892, 977 / 1001 |
| 4 | 500 | 444.2, 457.6, 433.6 | 488.0, 482.4, 488.4 | 445 → 486 | 960 / 1001, 783 / 902, 880 / 923 | 238 / 268, 323 / 349, 183 / 210 |
| 1 | 250 | 155.6, 146.7, 142.2 | 165.9, 156.7, 152.4 | 148 → 158 | 2532 / 2565, 2894 / 2864, 2812 / 2818 | 2819 / 2763, 2786 / 2796, 2654 / 2650 |
| 2 | 150 | 144.0, 146.8, 146.6 | 145.7, 146.4, 148.7 | 146 → 147 | 549 / 462, 320 / 360, 346 / 391 | 366 / 326, 369 / 407, 181 / 210 |

No request failed in any run. Two processes complete 2.35 times what one does and three 3.07 times. One process does
better when it is not flooded, so the stricter comparison is with its mean at 250 it/s offered, 158: **2.10 times with two
and 2.75 times with three.** Four processes are close to the 500 it/s offered, so their limit was not reached.

| What, mean of three runs at 500 it/s offered, before → after | 1 process | 2 | 3 | 4 |
|---|---|---|---|---|
| CPU of each API process (% of one CPU) | 110 → 112 | 111 → 109 | 110 → 111 | 110 → 107 |
| CPU of PostgreSQL (% of one CPU, 400 at most) | 95 → 98 | 170 → 172 | 233 → 235 | 279 → 293 |
| CPU of k6 (200 at most) | 29 → 31 | 42 → 45 | 55 → 60 | 66 → 63 |
| CPU of Redis (shares 200 with MongoDB and the worker) | 5 → 6 | 7 → 7 | 9 → 9 | 10 → 11 |
| CPU of the worker | 3 → 3 | 3 → 2 | 2 → 2 | 2 → 2 |
| Event-loop delay, p99 (ms) | 25 → 25 | 22 → 20 | 20 → 22 | 23 → 26 |
| Wait for a pooled connection (ms) | 1354 → 1014 | 645 → 433 | 338 → 244 | 223 → 34 |
| A connection held per transaction (ms) | 16.0 → 11.9 | 16.6 → 10.4 | 14.3 → 11.9 | 17.2 → 11.5 |
| … of that PostgreSQL works (ms) | 1.1 → 1.1 | 1.2 → 1.0 | 1.1 → 1.1 | 1.3 → 1.4 |
| … of that it waits for the API process (ms) | 14.8 → 10.8 | 15.4 → 9.4 | 13.2 → 10.8 | 15.9 → 10.1 |
| Connections in a transaction, on average | 7.2 → 6.7 | 14.7 → 13.1 | 21.9 → 19.4 | 29.1 → 21.9 |
| Advance of the audit chain head, with the wait for its lock (ms) | 4.6 → 5.3 | 5.4 → 5.0 | 4.9 → 5.9 | 5.9 → 5.5 |
| Execution and planning in PostgreSQL per request (ms) | 1.89 → 1.77 | 1.93 → 1.45 | 1.71 → 1.58 | 2.02 → 1.91 |
| WAL per request (kB) | 1.7 → 1.8 | 1.6 → 1.6 | 1.6 → 1.6 | 1.6 → 1.7 |
| WAL flushes per second | 114 → 137 | 216 → 284 | 331 → 341 | 341 → 380 |
| Time of one WAL flush, the wait of a commit (ms) | 1.13 → 1.10 | 1.20 → 1.06 | 1.16 → 1.18 | 1.36 → 1.42 |

**The cause.** In a CPU profile of one process, 44 % of the time went to the database client: building a statement,
writing it to the socket, reading the answer. A connection was held for about 15 ms per transaction, of which PostgreSQL
worked 1 ms; the rest was waiting for the API process to send the next statement. Not the cause: the lock of the audit
chain head (5 ms to advance it, but a connection waited for a lock in only 0.3 % of the samples), the
WAL (one flush takes about 1.1 ms and serves several commits), and Redis.

**The change: fewer statements.** `BEGIN` and the tenant go out in one message (`tenant-client.js`); an application and the
first row of its history are one statement; the financial settings of a tenant that a committed transaction has locked are
not locked again. Row-level security, the order of the audit chain, every lock and idempotency are as before.

| Request | Statements before | After |
|---|---|---|
| List applications | 5 | 4 |
| Read the case queue | 6 | 5 |
| Create an application | 13 | 10 |
| Submit | 14 | 13 |
| Assess | 36 | 35 |
| Claim a case | 13 | 12 |
| Decide | 19 | 18 |

`round-trips.test.js` fails when a statement comes back, and `tenant-transaction.test.js` holds the rules of the one
message: the tenant is checked, always set, and gone when the transaction ends.

**Next limit.** PostgreSQL uses about 0.75 of a CPU for each 125 it/s, so its four CPUs would be full at roughly five
API processes on this machine. That is an estimate, not a measurement.

## Sizing guidance until then

Start with 2 API replicas (12 Deployment architecture: 1 to 2 vCPU each; one process cannot use more than about 1.2) and
add a replica when the CPU of the API stays above 80 % of one vCPU. Size the PostgreSQL connection limit to
at least 10 per replica plus the worker and migrations. Revisit after the 50 requests/s test.
