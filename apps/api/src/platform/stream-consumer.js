// Redis Streams consumer (10 Event architecture, ADR-0020): one consumer group per purpose over the relay's stream.
// - Delivery: XREADGROUP gives each new entry to one consumer of the group. The handler runs through consume(), whose
//   dedupe row and side effect share one transaction inside the event's tenant; the entry is acknowledged (XACK) only
//   after that transaction commits. A crash before the commit leaves no side effect; a crash between the commit and the
//   acknowledgement leaves the entry pending, and its redelivery finds the dedupe row and only acknowledges. So each
//   side effect happens exactly once.
// - Abandoned entries: XAUTOCLAIM takes over entries another consumer has held longer than minIdleMs.
// - Poison: an entry that is not a valid envelope, or whose handler refuses it as permanent (PoisonMessageError), or that
//   has been delivered maxDeliveries times, is copied to the dead-letter stream `<stream>:dlq` and acknowledged, so it
//   never blocks the group. A transient failure is left pending and retried on its next claim.
import { z } from 'zod';
import { consume } from './outbox.js';

/** A failure that no retry can fix (unknown aggregate, malformed payload): the entry goes to the dead letters. */
export class PoisonMessageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'PoisonMessageError';
  }
}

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

/** Times delivered, from an XPENDING extended reply. @param {unknown} rows */
const deliveryCount = (rows) => {
  const first = Array.isArray(rows) ? rows[0] : null;
  return Array.isArray(first) && typeof first[3] === 'number' ? first[3] : 1;
};

/**
 * @param {{ db: import('knex').Knex, redis: import('ioredis').Redis, stream: string, group: string, consumer: string,
 *   eventTypes: string[], handle: (tx: Tx, event: Envelope) => Promise<void>, logger?: import('pino').Logger,
 *   minIdleMs?: number, maxDeliveries?: number, batch?: number, blockMs?: number, hooks?: Hooks }} opts
 */
export function createStreamConsumer(opts) {
  const { db, redis, stream, group, consumer, eventTypes, handle, logger, hooks = {} } = opts;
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
    logger?.warn({ stream, group, entryId: id, reason }, 'event moved to the dead-letter stream');
  }

  /** How many times the group has delivered the entry. @param {string} id */
  async function deliveries(id) {
    return deliveryCount(await redis.xpending(stream, group, id, id, 1));
  }

  /** Handles one entry. @param {StreamEntry} entry @returns {Promise<'done' | 'dead' | 'retry'>} */
  async function process([id, fields]) {
    const event = envelopeOfEntry(fields);
    if (!event) return deadLetter(id, fields, 'not a valid event envelope').then(() => 'dead');
    if (!eventTypes.includes(event.eventType)) return redis.xack(stream, group, id).then(() => 'done');
    if ((await deliveries(id)) > maxDeliveries)
      return deadLetter(id, fields, `delivered more than ${maxDeliveries} times`).then(() => 'dead');
    try {
      await consume(db, group, event, async (tx, e) => {
        await handle(tx, e);
        await hooks.beforeCommit?.();
      });
    } catch (err) {
      if (err instanceof PoisonMessageError) return deadLetter(id, fields, err.message).then(() => 'dead');
      logger?.warn(
        { stream, group, entryId: id, err: { name: err instanceof Error ? err.name : 'unknown' } },
        'event will be retried',
      );
      return 'retry';
    }
    await hooks.beforeAck?.();
    await redis.xack(stream, group, id);
    return 'done';
  }

  /** @param {StreamEntry[]} entries */
  async function processAll(entries) {
    const counts = { done: 0, dead: 0, retry: 0 };
    for (const entry of entries) counts[await process(entry)] += 1;
    return counts;
  }

  return {
    ensureGroup,
    dlq,
    /**
     * One pass: take over abandoned entries, then read new ones (blocking up to blockMs), and handle each in order.
     * @returns {Promise<{ done: number, dead: number, retry: number }>}
     */
    async tick() {
      const claimed = await redis.xautoclaim(stream, group, consumer, minIdleMs, '0-0', 'COUNT', batch);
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
      return processAll([...entriesOf(Array.isArray(claimed) ? claimed[1] : []), ...entriesOf(fresh)]);
    },
  };
}
