// Pipeline steps 4 and 6 (08 API architecture): fixed one-minute windows in Redis. Global keys hold no tenant data.
// Redis down or slow (failure-mode analysis, ADR-0021): public auth routes fail CLOSED with 503 (credential guessing
// is worse than a short login outage); every other route fails OPEN with a warning log (availability first).
import { AppError } from '@credx/contracts/errors';
import { withTimeout } from '../platform/timeout.js';

export const REDIS_TIMEOUT_MS = 250;

/** @typedef {import('express').Request} Req */

/**
 * @param {{ redis: import('ioredis').Redis, group: string, limit: number, key: (req: Req) => string,
 *   now?: () => Date, failClosed?: boolean, logger?: import('pino').Logger }} opts
 * @returns {import('express').RequestHandler}
 */
export function rateLimit({ redis, group, limit, key, now = () => new Date(), failClosed = false, logger }) {
  /** @param {string} redisKey @param {number} ttl */
  async function count(redisKey, ttl) {
    const n = await withTimeout(redis.incr(redisKey), REDIS_TIMEOUT_MS, 'redis');
    if (n === 1) await withTimeout(redis.expire(redisKey, ttl), REDIS_TIMEOUT_MS, 'redis');
    return n;
  }
  return async (req, res, next) => {
    const windowSec = 60;
    const nowSec = Math.floor(now().getTime() / 1000);
    const window = nowSec - (nowSec % windowSec);
    let n;
    try {
      n = await count(`rl:${group}:${key(req)}:${window}`, windowSec + 1);
    } catch {
      if (failClosed) {
        res.setHeader('Retry-After', '5');
        throw new AppError('SERVICE_UNAVAILABLE', 'The service is temporarily unavailable; retry shortly.');
      }
      logger?.warn({ group }, 'rate limit skipped: redis unavailable');
      next();
      return;
    }
    if (n > limit) {
      res.setHeader('Retry-After', String(window + windowSec - nowSec));
      throw new AppError('RATE_LIMITED', 'Too many requests; retry later.');
    }
    next();
  };
}
