// Redis Streams consumer (10 Event architecture, ADR-0020): one consumer group per purpose over the relay's stream.
// - Delivery: XREADGROUP gives each new entry to one consumer of the group. The handler runs through consume(), whose
//   dedupe row and side effect share one transaction inside the event's tenant; the entry is acknowledged (XACK) only
//   after that transaction commits. A crash before the commit leaves no side effect; a crash between the commit and the
//   acknowledgement leaves the entry pending, and its redelivery finds the dedupe row and only acknowledges. So each
//   side effect happens exactly once.
// - Abandoned entries: XAUTOCLAIM takes over entries another consumer has held longer than minIdleMs.
// - Poison: an entry that is not a valid envelope, or whose handler refuses it as permanent (PoisonMessageError), or whose
//   handler has been attempted more than maxDeliveries times, is copied to the dead-letter stream `<stream>:dlq` and acknowledged, so it
//   never blocks the group. A transient failure is left pending and retried on its next claim.
// - Outages (review rounds 1 and 2): while PostgreSQL is unreachable the consumer neither claims nor reads; a connection
//   error mid-batch stops the batch and gives that attempt back, so an outage never spends attempts or dead-letters. A stream or group
//   that disappeared (Redis restarted without persistence) is recreated. replayStreamDeadLetters puts dead letters back.
// - Tracing (finish run, task 10): each entry is handled under the request id that enqueued its event (the envelope's
//   correlationId), so the consumer's log lines and the audit events its handler writes carry the request's id.
// - Metrics: failed attempts and dead-lettered entries are counted in the Redis hash `<stream>:metrics:<group>`, which
//   /metrics reads (streamMetrics), since the worker has no HTTP port. Counts only: no ids, no payload.
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { consume } from './outbox.js';
import { isUnavailable } from './db.js';
import { runWithContext } from './context.js';
import { uuidv7 } from './ids.js';

/** A failure that no retry can fix (unknown aggregate, malformed payload): the entry goes to the dead letters. */
export class PoisonMessageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'PoisonMessageError';
  }
}

/** The Redis hash of a group's failure counters (fields failed and dead). @param {string} stream @param {string} group */
export const metricsKey = (stream, group) => `${stream}:metrics:${group}`;

const RequestId = z.uuid();

/** The id an entry is handled under: the request that enqueued it, else a new one. @param {Envelope} event */
const requestIdOf = (event) =>
  RequestId.safeParse(event.correlationId).success ? String(event.correlationId) : uuidv7();

const Envelope = z.object({
  eventId: z.uuid(),
  eventType: z.string().min(1).max(200),
  schemaVersion: z.int().min(1),
  occurredAt: z.string(),
  organizationId: z.uuid(),
  aggregateType: z.string().min(1),
  aggregateId: z.uuid(),
  correlationId: z.string().nullable(),
  causationId: z.string().nullable(),
  producer: z.string(),
  payload: z.unknown(),
});

/** @typedef {import('./outbox.js').Envelope} Envelope */
/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {[id: string, fields: string[]]} StreamEntry */
/**
 * Test seams for crash testing: beforeCommit runs inside the transaction after the side effect, beforeAck between the
 * commit and the acknowledgement. @typedef {{ beforeCommit?: () => Promise<void> | void, beforeAck?: () => Promise<void> | void }} Hooks
 */

/** The envelope of an entry, or null when it is not one. @param {string[]} fields @returns {Envelope | null} */
export function envelopeOfEntry(fields) {
  const at = fields.indexOf('envelope');
  if (at === -1 || at % 2 !== 0) return null;
  try {
    const parsed = Envelope.safeParse(JSON.parse(fields[at + 1]));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** @param {unknown} e @returns {e is StreamEntry} */
const isEntry = (e) =>
  Array.isArray(e) &&
  typeof e[0] === 'string' &&
  Array.isArray(e[1]) &&
  e[1].every((f) => typeof f === 'string');

/** The entries of an XREADGROUP or XAUTOCLAIM reply (deleted entries come back without fields and are skipped). @param {unknown} list */
const entriesOf = (list) => (Array.isArray(list) ? list.filter(isEntry) : []);

/**
 * @param {{ db: import('knex').Knex, redis: import('ioredis').Redis, stream: string, group: string, consumer: string,
 *   eventTypes: string[], handle: (tx: Tx, event: Envelope) => Promise<void>, logger?: import('pino').Logger,
 *   minIdleMs?: number, maxDeliveries?: number, batch?: number, blockMs?: number, hooks?: Hooks,
 *   signal?: AbortSignal }} opts `signal` stops a batch after the entry in hand; the rest stay pending
 */
export function createStreamConsumer(opts) {
  const { db, redis, stream, group, consumer, eventTypes, handle, logger, signal, hooks = {} } = opts;
  const { minIdleMs = 30_000, maxDeliveries = 5, batch = 50, blockMs = 1000 } = opts;
  const dlq = `${stream}:dlq`;

  /** Creates the group at the start of the stream (MKSTREAM); an existing group is kept. */
  async function ensureGroup() {
    await redis.xgroup('CREATE', stream, group, '0', 'MKSTREAM').catch((err) => {
      if (!String(err?.message).includes('BUSYGROUP')) throw err;
    });
  }

  /** @param {string} id @param {string[]} fields @param {string} reason */
  async function deadLetter(id, fields, reason) {
    await redis.xadd(dlq, '*', 'sourceId', id, 'group', group, 'reason', reason.slice(0, 500), ...fields);
    await redis.xack(stream, group, id);
    await redis.hdel(attemptsKey, id);
    await redis.hincrby(metricsKey(stream, group), 'dead', 1);
    logger?.warn({ stream, group, entryId: id, reason }, 'event moved to the dead-letter stream');
  }

  // Attempts are counted here, not from XPENDING delivery counts (review round 2): an attempt is counted when the
  // handler starts (so a crash counts) and given back when it fails because the database is unreachable (so an outage
  // never counts); entries fetched but never tried are never counted.
  const attemptsKey = `${stream}:attempts:${group}`;
  /** Handles one entry. @param {StreamEntry} entry @returns {Promise<'done' | 'dead' | 'retry' | 'stop'>} */
  async function process([id, fields]) {
    const event = envelopeOfEntry(fields);
    if (!event) return deadLetter(id, fields, 'not a valid event envelope').then(() => 'dead');
    if (!eventTypes.includes(event.eventType)) return redis.xack(stream, group, id).then(() => 'done');
    const context = { requestId: requestIdOf(event), orgId: event.organizationId };
    return runWithContext(context, () => handleEvent(id, fields, event));
  }

  /** @param {string} id @param {string[]} fields @param {Envelope} event @returns {Promise<'done' | 'dead' | 'retry' | 'stop'>} */
  async function handleEvent(id, fields, event) {
    if ((await redis.hincrby(attemptsKey, id, 1)) > maxDeliveries)
      return deadLetter(id, fields, `attempted more than ${maxDeliveries} times`).then(() => 'dead');
    try {
      await consume(db, group, event, async (tx, e) => {
        await handle(tx, e);
        await hooks.beforeCommit?.();
      });
    } catch (err) {
      if (err instanceof PoisonMessageError) return deadLetter(id, fields, err.message).then(() => 'dead');
      if (isUnavailable(err)) return redis.hincrby(attemptsKey, id, -1).then(() => 'stop');
      await redis.hincrby(metricsKey(stream, group), 'failed', 1);
      logger?.warn(
        { stream, group, entryId: id, err: { name: err instanceof Error ? err.name : 'unknown' } },
        'event will be retried',
      );
      return 'retry';
    }
    await hooks.beforeAck?.();
    await redis.xack(stream, group, id);
    await redis.hdel(attemptsKey, id);
    logger?.info({ stream, group, entryId: id, eventType: event.eventType }, 'event handled');
    return 'done';
  }

  /** @param {StreamEntry[]} entries */
  async function processAll(entries) {
    const counts = { done: 0, dead: 0, retry: 0 };
    for (const entry of entries) {
      if (signal?.aborted) break;
      const outcome = await process(entry);
      if (outcome === 'stop') {
        counts.retry += 1;
        break; // the database went away: leave the rest pending, untouched
      }
      counts[outcome] += 1;
    }
    return counts;
  }

  /** True when PostgreSQL answers. */
  const databaseUp = () =>
    db.raw('select 1').then(
      () => true,
      () => false,
    );
  let claimCursor = '0-0';

  /** Entries to handle: abandoned ones (resuming the XAUTOCLAIM cursor), then new ones. */
  async function fetch() {
    const claimed = await redis.xautoclaim(stream, group, consumer, minIdleMs, claimCursor, 'COUNT', batch);
    claimCursor = Array.isArray(claimed) && typeof claimed[0] === 'string' ? claimed[0] : '0-0';
    const read = await redis.xreadgroup(
      'GROUP',
      group,
      consumer,
      'COUNT',
      batch,
      'BLOCK',
      blockMs,
      'STREAMS',
      stream,
      '>',
    );
    const fresh = Array.isArray(read) && Array.isArray(read[0]) ? read[0][1] : [];
    return [...entriesOf(Array.isArray(claimed) ? claimed[1] : []), ...entriesOf(fresh)];
  }

  return {
    ensureGroup,
    dlq,
    /**
     * One pass: take over abandoned entries, then read new ones (blocking up to blockMs), and handle each in order.
     * @returns {Promise<{ done: number, dead: number, retry: number }>}
     */
    async tick() {
      const idle = { done: 0, dead: 0, retry: 0 };
      if (!(await databaseUp())) {
        await sleep(blockMs, undefined, { signal }).catch(() => undefined);
        return idle;
      }
      try {
        return await processAll(await fetch());
      } catch (err) {
        if (!String(err instanceof Error ? err.message : err).includes('NOGROUP')) throw err;
        await ensureGroup();
        claimCursor = '0-0';
        return idle;
      }
    },
  };
}

/**
 * Puts a stream's dead letters back on the stream as new entries (their original fields), for every group to process
 * again; consume() deduplicates what a group already did. Dry run unless `execute`.
 * @param {import('ioredis').Redis} redis @param {string} stream @param {{ execute: boolean }} opts
 */
export async function replayStreamDeadLetters(redis, stream, { execute }) {
  const dlq = `${stream}:dlq`;
  const entries = entriesOf(await redis.xrange(dlq, '-', '+'));
  if (execute)
    for (const [id, fields] of entries) {
      const original = fields.slice(6); // sourceId, group and reason come first (deadLetter)
      await redis.xadd(stream, '*', ...original);
      await redis.xdel(dlq, id);
    }
  return { replayed: entries.length };
}
