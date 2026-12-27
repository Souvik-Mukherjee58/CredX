// /healthz (liveness, no dependencies) and /readyz (PostgreSQL, MongoDB, Redis) (12 Health endpoints).
import express from 'express';
import { errorEnvelope } from '@credx/contracts/errors';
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

/** @param {{ db: import('knex').Knex, mongo: import('mongodb').Db, redis: import('ioredis').Redis, extraReady?: Record<string, () => Promise<unknown>>,
 *   isStopping?: () => boolean }} deps */
export function createHealthRoutes({ db, mongo, redis, extraReady = {}, isStopping = () => false }) {
  const router = express.Router();
  router.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });
  router.get('/readyz', async (_req, res) => {
    if (isStopping()) {
      res.status(503).json(errorEnvelope('SERVICE_UNAVAILABLE', 'The service is stopping.', [], reqId()));
      return;
    }
    const stores = {
      postgres: () => db.raw('select 1'),
      mongo: () => mongo.command({ ping: 1 }),
      redis: () => redis.ping(),
      ...extraReady,
    };
    const checks = Object.fromEntries(
      await Promise.all(Object.entries(stores).map(async ([name, check]) => [name, await status(check)])),
    );
    const ready = Object.values(checks).every((s) => s === 'ok');
    if (ready) {
      res.json({ status: 'ok', checks });
      return;
    }
    const down = Object.entries(checks)
      .filter(([, s]) => s !== 'ok')
      .map(([path]) => ({ path, message: 'down' }));
    res.status(503).json(errorEnvelope('SERVICE_UNAVAILABLE', 'A dependency is unavailable.', down, reqId()));
  });
  return router;
}
