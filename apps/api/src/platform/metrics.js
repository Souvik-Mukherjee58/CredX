// Prometheus metrics (observability strategy "Metrics"; ADR-0016 proposes prom-client; quality run 2.12).
// RED per route (rate, errors, duration) with the route pattern as label, never the raw URL (no ids, no PII);
// outbox depth and lag read from PostgreSQL at scrape time; model drift read at scrape time from the scoring module.
import client from 'prom-client';
import { timeoutKind } from './db.js';
import { onTiming } from './timings.js';
import { registerStreamMetrics } from './stream-metrics.js';

/**
 * @typedef {{ db: import('knex').Knex, redis?: import('ioredis').Redis,
 *   groups?: import('./stream-metrics.js').WatchedGroup[] }} MetricsDeps
 */

/** Route pattern of each request, recorded by the router when a route matches. @type {WeakMap<import('express').Request, string>} */
const patterns = new WeakMap();

/** @param {string} pattern @returns {import('express').RequestHandler} */
export const labelRoute = (pattern) => (req, _res, next) => {
  patterns.set(req, pattern);
  next();
};

/**
 * Observes how long each connection request waits in knex's pool (tarn events acquireRequest and acquireSuccess).
 * @param {import('knex').Knex} db @param {(seconds: number) => void} observe
 */
function watchPool(db, observe) {
  const pool = db.client?.pool;
  if (!pool || typeof pool.on !== 'function') return;
  /** @type {Map<number, number>} */
  const started = new Map();
  pool.on('acquireRequest', (/** @type {number} */ id) => started.set(id, performance.now()));
  const done = (/** @type {number} */ id) => {
    const at = started.get(id);
    started.delete(id);
    if (at !== undefined) observe((performance.now() - at) / 1000);
  };
  pool.on('acquireSuccess', done);
  pool.on('acquireFail', (/** @type {number} */ id) => started.delete(id));
}

/**
 * Counts work a time limit ended. PostgreSQL's own limits arrive as query errors; a wait for the pool or for a new
 * connection fails before any query exists.
 * @param {import('knex').Knex} db @param {(kind: import('./db.js').TimeoutKind) => void} count
 */
function watchTimeouts(db, count) {
  const observe = (/** @type {unknown} */ err) => {
    const kind = timeoutKind(err);
    if (kind) count(kind);
  };
  db.on('query-error', observe);
  const pool = db.client?.pool;
  if (pool && typeof pool.on === 'function')
    pool.on('acquireFail', (/** @type {number} */ _id, /** @type {unknown} */ err) => observe(err));
}

/** @param {MetricsDeps} deps */
export function createMetrics({ db, redis, groups = [] }) {
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry });
  if (redis) registerStreamMetrics(registry, { redis, groups });
  const requests = new client.Counter({
    name: 'credx_http_requests_total',
    help: 'HTTP requests by method, route pattern and status',
    labelNames: ['method', 'route', 'status'],
    registers: [registry],
  });
  const duration = new client.Histogram({
    name: 'credx_http_request_duration_seconds',
    help: 'HTTP request duration by method and route pattern',
    labelNames: ['method', 'route'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.4, 0.8, 1.6, 3.2],
    registers: [registry],
  });
  /** Outbox depth and oldest unpublished event over every tenant (platform function; numbers only). */
  const outboxStats = async () => {
    const { rows } = await db.raw('SELECT pending, oldest FROM credx_outbox_stats()');
    return {
      pending: Number(rows[0]?.pending ?? 0),
      oldest: rows[0]?.oldest ? new Date(rows[0].oldest) : null,
    };
  };
  new client.Gauge({
    name: 'credx_outbox_pending_events',
    help: 'Outbox events not yet published (queue depth)',
    registers: [registry],
    async collect() {
      this.set((await outboxStats()).pending);
    },
  });
  new client.Gauge({
    name: 'credx_outbox_oldest_unpublished_age_seconds',
    help: 'Age of the oldest unpublished outbox event (relay lag); alert above 60 s',
    registers: [registry],
    async collect() {
      const { oldest } = await outboxStats();
      this.set(oldest === null ? 0 : Math.max((Date.now() - oldest.getTime()) / 1000, 0));
    },
  });
  new client.Gauge({
    name: 'credx_outbox_dead_letters_waiting',
    help: 'Outbox events that failed every attempt and wait for a replay; alert above 0',
    registers: [registry],
    async collect() {
      const { rows } = await db.raw('SELECT credx_outbox_dead_letters_waiting() AS n');
      this.set(Number(rows[0].n));
    },
  });
  new client.Gauge({
    name: 'credx_underwriting_oldest_unclaimed_case_age_seconds',
    help: 'Age of the oldest underwriting case nobody has claimed yet (NEW or QUEUED), over every tenant',
    registers: [registry],
    async collect() {
      const { rows } = await db.raw('SELECT credx_oldest_unclaimed_case() AS oldest');
      const oldest = rows[0]?.oldest ? new Date(rows[0].oldest).getTime() : null;
      this.set(oldest === null ? 0 : Math.max((Date.now() - oldest) / 1000, 0));
    },
  });
  // Task 8: the two places a write can wait, measured apart: a free connection from the pool, and the tenant's audit
  // chain head (its row lock serializes the tenant's audited writes until commit).
  const poolWait = new client.Histogram({
    name: 'credx_db_pool_acquire_seconds',
    help: 'Time a query waited for a free PostgreSQL connection from the pool',
    buckets: [0.0005, 0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [registry],
  });
  const auditHead = new client.Histogram({
    name: 'credx_audit_chain_head_seconds',
    help: 'Time to advance a tenant audit chain head, including the wait for its row lock',
    buckets: [0.0005, 0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [registry],
  });
  const failedAuditChecks = new client.Counter({
    name: 'credx_audit_checks_failed_total',
    help: 'Audit chain checks through the API that found a broken chain; alert on any increase',
    registers: [registry],
  });
  onTiming('audit_check_failed', () => failedAuditChecks.inc());
  onTiming('audit_chain_head', (s) => auditHead.observe(s));
  watchPool(db, (s) => poolWait.observe(s));
  const timeouts = new client.Counter({
    name: 'credx_db_timeouts_total',
    help: 'PostgreSQL work ended by a time limit, by kind',
    labelNames: ['kind'],
    registers: [registry],
  });
  for (const kind of ['statement', 'lock', 'deadlock', 'idle_transaction', 'pool', 'connect'])
    timeouts.inc({ kind }, 0);
  watchTimeouts(db, (kind) => timeouts.inc({ kind }));
  /** @type {() => Promise<{ model: string, feature: string, psi: number }[]>} */
  let driftSource = async () => [];
  new client.Gauge({
    name: 'credx_model_feature_psi',
    help: 'Population stability index of a scorecard feature on recent live inputs; alert above 0.25',
    labelNames: ['model', 'feature'],
    registers: [registry],
    async collect() {
      this.reset();
      for (const d of await driftSource()) this.set({ model: d.model, feature: d.feature }, d.psi);
    },
  });

  /** @returns {import('express').RequestHandler} */
  function middleware() {
    return (req, res, next) => {
      const end = duration.startTimer();
      res.on('finish', () => {
        const route = patterns.get(req) ?? 'unmatched';
        requests.inc({ method: req.method, route, status: String(res.statusCode) });
        end({ method: req.method, route });
      });
      next();
    };
  }

  /** The scoring module supplies the drift values read at scrape time. @param {typeof driftSource} source */
  const useDriftSource = (source) => {
    driftSource = source;
  };

  return { registry, middleware, useDriftSource };
}
/** @typedef {ReturnType<typeof createMetrics>} Metrics */
