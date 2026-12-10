// /healthz (liveness, no dependencies) and /readyz (PostgreSQL, MongoDB, Redis) (12 Health endpoints).
import express from 'express';
import { reqId } from './middleware.js';

/** @template T @param {Promise<T>} p @param {number} ms @returns {Promise<T>} */
function withTimeout(p, ms) {
  return Promise.race([
    p,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms).unref()),
  ]);
}

/** @param {() => Promise<unknown>} check */
async function status(check) {
  try {
    await withTimeout(check(), 2000);
    return 'ok';
  } catch {
    return 'down';
  }
}

/** @param {{ db: import('knex').Knex, mongo: import('mongodb').Db, redis: import('ioredis').Redis, extraReady?: Record<string, () => Promise<unknown>> }} deps */
export function createHealthRoutes({ db, mongo, redis, extraReady = {} }) {
  const router = express.Router();
  router.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });
  router.get('/readyz', async (_req, res) => {
    const checks = {
      postgres: await status(() => db.raw('select 1')),
      mongo: await status(() => mongo.command({ ping: 1 })),
      redis: await status(() => redis.ping()),
    };
    for (const [name, check] of Object.entries(extraReady))
      Object.assign(checks, { [name]: await status(check) });
    const ready = Object.values(checks).every((s) => s === 'ok');
    if (ready) {
      res.json({ status: 'ok', checks });
      return;
    }
    res.status(503).json({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'A dependency is unavailable.',
        details: Object.entries(checks)
          .filter(([, s]) => s !== 'ok')
          .map(([path]) => ({ path, message: 'down' })),
        requestId: reqId(),
      },
    });
  });
  return router;
}
