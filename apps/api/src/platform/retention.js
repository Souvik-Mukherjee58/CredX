// Data retention jobs (SDE-3 hardening, task 6; 10 Event architecture "Cleanup"). Each deletes in small batches and is
// safe to run twice at once and on several workers:
// - published outbox rows older than OUTBOX_RETENTION_MS, and expired idempotency records: reviewed platform functions
//   that take rows with FOR UPDATE SKIP LOCKED (migration 20261226000004);
// - Redis Streams: XTRIM MINID below the oldest entry any consumer group still needs, so no entry that a group has not
//   acknowledged (pending, or not yet delivered) is ever removed; a stream with no group is never trimmed, because
//   nothing is known to have processed it. Dead-letter streams are kept for review.

export const OUTBOX_RETENTION_MS = 7 * 24 * 3600 * 1000;
export const STREAM_MIN_AGE_MS = 24 * 3600 * 1000;
const DEFAULT_BATCH = 500;
const MAX_BATCHES = 200;

/**
 * Calls a batch delete until a batch comes back short, at most MAX_BATCHES times. @param {() => Promise<number>} once
 * @param {number} batch @returns {Promise<{ deleted: number, batches: number[] }>}
 */
async function inBatches(once, batch) {
  /** @type {number[]} */
  const batches = [];
  for (let i = 0; i < MAX_BATCHES; i += 1) {
    const n = await once();
    batches.push(n);
    if (n < batch) break;
  }
  return { deleted: batches.reduce((s, n) => s + n, 0), batches };
}

/** @param {import('knex').Knex} db @param {{ now: Date, batch?: number }} opts */
export function purgePublishedOutbox(db, { now, batch = DEFAULT_BATCH }) {
  const before = new Date(now.getTime() - OUTBOX_RETENTION_MS);
  return inBatches(
    async () => (await db.raw('SELECT credx_purge_published_outbox(?, ?) AS n', [before, batch])).rows[0].n,
    batch,
  );
}

/** @param {import('knex').Knex} db @param {{ now: Date, batch?: number }} opts */
export function purgeExpiredIdempotency(db, { now, batch = DEFAULT_BATCH }) {
  return inBatches(
    async () => (await db.raw('SELECT credx_purge_expired_idempotency(?, ?) AS n', [now, batch])).rows[0].n,
    batch,
  );
}

/** A stream id as [ms, seq] numbers. @param {string} id */
const parts = (id) => id.split('-').map(Number);
/** @param {string} x @param {string} y */
const lower = (x, y) => {
  const [xm, xs] = parts(x);
  const [ym, ys] = parts(y);
  return xm < ym || (xm === ym && xs < ys) ? x : y;
};

/** Field values of an XINFO reply (a flat [key, value, ...] list). @param {unknown} row @param {string} key */
function field(row, key) {
  if (!Array.isArray(row)) return undefined;
  const at = row.indexOf(key);
  return at >= 0 && at % 2 === 0 ? row[at + 1] : undefined;
}

/**
 * The lowest id a group still needs: its oldest pending entry, or, with nothing pending, the entry after its
 * last-delivered id (MINID keeps the id given, so the last delivered entry itself stays: one entry of slack).
 * @param {import('ioredis').Redis} redis @param {string} stream @param {unknown} info
 */
async function neededFrom(redis, stream, info) {
  const name = String(field(info, 'name'));
  const pending = await redis.xpending(stream, name);
  const oldest = Array.isArray(pending) && Number(pending[0]) > 0 ? String(pending[1]) : null;
  return oldest ?? String(field(info, 'last-delivered-id') ?? '0-0');
}

/**
 * Trims entries every consumer group has acknowledged and that are older than minAgeMs. Returns the number removed.
 * @param {import('ioredis').Redis} redis @param {string} stream @param {{ now: Date, minAgeMs?: number }} opts
 */
export async function trimStream(redis, stream, { now, minAgeMs = STREAM_MIN_AGE_MS }) {
  const groups = await redis.xinfo('GROUPS', stream).catch(() => []);
  if (!Array.isArray(groups) || groups.length === 0) return 0;
  let threshold = `${Math.max(now.getTime() - minAgeMs, 0)}-0`;
  for (const info of groups) threshold = lower(threshold, await neededFrom(redis, stream, info));
  return Number(await redis.xtrim(stream, 'MINID', threshold));
}

/**
 * Trims every relay stream (`<prefix>*`, not dead-letter streams). @param {import('ioredis').Redis} redis
 * @param {{ now: Date, prefix?: string, minAgeMs?: number }} opts
 */
export async function trimStreams(redis, { now, prefix = 'events:', minAgeMs }) {
  let cursor = '0';
  let removed = 0;
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100, 'TYPE', 'stream');
    cursor = next;
    for (const key of keys.filter((k) => !k.endsWith(':dlq')))
      removed += await trimStream(redis, key, { now, minAgeMs });
  } while (cursor !== '0');
  return removed;
}
