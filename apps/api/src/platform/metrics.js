// Prometheus metrics (observability strategy "Metrics"; ADR-0016 proposes prom-client; quality run 2.12).
// RED per route (rate, errors, duration) with the route pattern as label, never the raw URL (no ids, no PII);
// outbox depth and lag read from PostgreSQL at scrape time; model drift read at scrape time from the scoring module.
import client from 'prom-client';

/** @typedef {{ db: import('knex').Knex }} MetricsDeps */

/** Route pattern of each request, recorded by the router when a route matches. @type {WeakMap<import('express').Request, string>} */
const patterns = new WeakMap();

/** @param {string} pattern @returns {import('express').RequestHandler} */
export const labelRoute = (pattern) => (req, _res, next) => {
  patterns.set(req, pattern);
  next();
};

/** @param {MetricsDeps} deps */
export function createMetrics({ db }) {
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry });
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
