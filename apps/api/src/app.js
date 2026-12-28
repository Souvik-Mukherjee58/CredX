// Express application factory. The middleware order is the fixed pipeline of 08 API architecture.
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { requestId, httpLogger, errorHandler, notFoundHandler } from './http/middleware.js';
import { buildRouter } from './http/router.js';
import { createHealthRoutes } from './http/health.js';
import { createModules } from './modules.js';
import { createMetrics } from './platform/metrics.js';
import { SUBMISSION_GROUP } from './modules/underwriting/index.js';
import { APPLICATION_TOPIC } from './modules/loan-applications/index.js';

/** @typedef {import('./deps.js').AppDeps} AppDeps */

/** Minimal CORS for the allow-list: disallowed origins get no CORS headers (the cors package is not approved). */
function cors(/** @type {string} */ list) {
  const allowed = new Set(list.split(',').map((s) => s.trim()));
  /** @param {import('express').Request} req @param {import('express').Response} res @param {import('express').NextFunction} next */
  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin !== undefined && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization,Content-Type,If-Match,Idempotency-Key,X-CSRF,X-Request-Id',
        );
        res.status(204).end();
        return;
      }
    }
    next();
  };
}

/** @param {AppDeps} deps */
export function createApp(deps) {
  const { config, logger } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.set('etag', false);
  app.use(requestId());
  app.use(helmet());
  app.use(cors(config.CORS_ALLOWED_ORIGINS));
  app.use(httpLogger(logger));
  // The consumer groups whose delivery /metrics reports (the relay's stream prefix is events:).
  const groups = [{ stream: `events:${APPLICATION_TOPIC}`, group: SUBMISSION_GROUP }];
  const metrics = createMetrics({ db: deps.db, redis: deps.redis, groups, logger });
  app.use(metrics.middleware());
  app.use(createHealthRoutes(deps));
  // Prometheus scrape endpoint on the API port; the edge (nginx) proxies /api/ only and compose publishes the API port on
  // localhost only, so it is not public. A deployment must keep the port private or put the endpoint behind auth.
  app.get('/metrics', async (_req, res) => {
    res.setHeader('Content-Type', metrics.registry.contentType);
    res.send(await metrics.registry.metrics());
  });
  const modules = createModules({ ...deps, metrics });
  const api = express.Router();
  // 11 Security architecture: no API response is cached by browsers or proxies.
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '1mb' }));
  api.use(cookieParser());
  api.use(
    buildRouter(modules.routes, {
      db: deps.db,
      redis: deps.redis,
      logger,
      config,
      auth: modules.auth,
      clock: deps.clock,
    }),
  );
  app.use('/api/v1', api);
  app.use(notFoundHandler());
  app.use(errorHandler(logger));
  return { app, routes: modules.routes, modules, metrics };
}
