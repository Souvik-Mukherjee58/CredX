// Pipeline step 10 (08 API architecture): Idempotency-Key on financial and state-changing POSTs (NFR-FIN-03).
// Without the header the request runs normally. With it:
// - same key still in flight: 409 CONFLICT (Redis lock, 30 s);
// - same key and same request hash, completed: the stored response, with `Idempotent-Replayed: true`;
// - same key, different request: 409 IDEMPOTENCY_KEY_REUSED.
import { AppError } from '@credx/contracts/errors';
import { IdempotencyHeaders } from '@credx/contracts/schemas';
import { requestHash, findRecord, LOCK_TTL_MS } from '../platform/idempotency.js';
import { extendContext } from '../platform/context.js';
import { reqId } from './middleware.js';
import { claimsOf, validOf } from './request-state.js';

/** @param {unknown} body @returns {number | undefined} */
function versionOf(body) {
  return body && typeof body === 'object' && 'version' in body && typeof body.version === 'number'
    ? body.version
    : undefined;
}

/**
 * @param {{ db: import('knex').Knex, redis: import('ioredis').Redis, status: number, now: () => Date }} opts
 * @returns {import('express').RequestHandler}
 */
export function idempotency({ db, redis, status, now }) {
  return async (req, res, next) => {
    if (req.get('idempotency-key') === undefined) {
      next();
      return;
    }
    const parsed = IdempotencyHeaders.safeParse(req.headers);
    if (!parsed.success)
      throw new AppError('VALIDATION_FAILED', 'Idempotency-Key is invalid.', [
        { path: 'idempotency-key', message: 'must be 8-128 URL-safe characters' },
      ]);
    const key = parsed.data['idempotency-key'];
    const { orgId } = claimsOf(req);
    const hash = requestHash(req.method, req.originalUrl.split('?')[0], validOf(req).body);
    const lock = `lock:idem:${orgId}:${key}`;
    if ((await redis.set(lock, reqId(), 'PX', LOCK_TTL_MS, 'NX')) !== 'OK')
      throw new AppError('CONFLICT', 'A request with this Idempotency-Key is still in progress.');
    res.on('close', () => {
      redis.del(lock).catch(() => undefined);
    });
    const record = await findRecord(db, orgId, key, now());
    if (record && !record.request_hash.equals(hash))
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was used with a different request.');
    if (record) {
      const version = versionOf(record.response_body);
      if (version !== undefined) res.setHeader('ETag', `"${version}"`);
      res.setHeader('Idempotent-Replayed', 'true');
      res.status(record.response_status).json({ data: record.response_body, meta: { requestId: reqId() } });
      return;
    }
    extendContext({ idempotency: { key, hash, status, stored: false } });
    next();
  };
}
