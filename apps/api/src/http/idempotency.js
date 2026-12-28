// Pipeline step 10 (08 API architecture): Idempotency-Key on financial and state-changing POSTs (NFR-FIN-03).
// Without the header the request runs normally. With it:
// - same key still in flight (Redis lock, 30 s): it waits up to WAIT_MS for the first answer, then 409 CONFLICT;
// - same key and same request hash, completed: the stored response, with `Idempotent-Replayed: true`;
// - same key, different request: 409 IDEMPOTENCY_KEY_REUSED.
import { setTimeout as pause } from 'node:timers/promises';
import { AppError } from '@credx/contracts/errors';
import { IdempotencyHeaders } from '@credx/contracts/schemas';
import { requestHash, findRecord, LOCK_TTL_MS } from '../platform/idempotency.js';
import { uuidv7 } from '../platform/ids.js';
import { extendContext } from '../platform/context.js';
import { withTimeout } from '../platform/timeout.js';
import { reqId } from './middleware.js';
import { claimsOf, stateOf, validOf } from './request-state.js';

const WAIT_MS = 5000;
const POLL_MS = 200;

/** Deletes the lock only when it still holds this request's id (compare and delete in one Redis step). */
export const RELEASE_IF_OWNER =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

/** @param {unknown} body @returns {number | undefined} */
function versionOf(body) {
  return body && typeof body === 'object' && 'version' in body && typeof body.version === 'number'
    ? body.version
    : undefined;
}

/**
 * The recorded answer, or the lock that lets this request run. While another request holds the lock this waits: a client
 * that lost its connection sends again at once and should hear how the first attempt ended. A process that died after its
 * commit leaves its lock behind, but the record already holds the answer.
 * @param {() => Promise<unknown>} acquire @param {() => ReturnType<typeof findRecord>} find @param {() => void} release
 */
async function firstAnswer(acquire, find, release) {
  const until = Date.now() + WAIT_MS;
  for (;;) {
    const acquired = (await acquire()) === 'OK';
    const record = await find().catch((err) => {
      if (acquired) release();
      throw err;
    });
    if (acquired || record || Date.now() >= until) return { acquired, record };
    await pause(POLL_MS);
  }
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
    const { orgId, userId } = claimsOf(req);
    // The caller is part of the hash: another member using the same key never gets this member's stored response.
    const hash = requestHash(req.method, req.originalUrl.split('?')[0], validOf(req).body, userId);
    const lock = `lock:idem:${orgId}:${key}`;
    // Not the request id: a client may send the same one with each retry, and one could then release another's lock.
    const owner = uuidv7();
    // Release only our own lock: a request that outlived the TTL must not delete a newer request's lock.
    const release = () => {
      redis.eval(RELEASE_IF_OWNER, 1, lock, owner).catch(() => undefined);
    };
    // Without Redis the in-flight lock cannot be taken, so an idempotent request fails closed (ADR-0021).
    const acquire = () => {
      const taking = redis.set(lock, owner, 'PX', LOCK_TTL_MS, 'NX');
      return withTimeout(taking, 250, 'redis').catch(() => {
        // The lock may still be taken after this refusal: given back, or every retry would wait for its end.
        taking.then(release, () => undefined);
        throw new AppError('SERVICE_UNAVAILABLE', 'The service is temporarily unavailable; retry shortly.');
      });
    };
    const { acquired, record } = await firstAnswer(acquire, () => findRecord(db, orgId, key, now()), release);
    if (acquired && record) release();
    if (record && !record.request_hash.equals(hash))
      throw new AppError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was used with a different request.');
    if (record) {
      const version = versionOf(record.response_body);
      if (version !== undefined) res.setHeader('ETag', `"${version}"`);
      res.setHeader('Idempotent-Replayed', 'true');
      res.status(record.response_status).json({ data: record.response_body, meta: { requestId: reqId() } });
      return;
    }
    if (!acquired)
      throw new AppError('CONFLICT', 'A request with this Idempotency-Key is still in progress.');
    // Held until the handler is done, not until the client is gone: a client that lost its connection tries again
    // while the first request still runs.
    stateOf(req).onHandled = release;
    extendContext({ idempotency: { key, hash, status, stored: false } });
    next();
  };
}
