// Redis Streams can lose entries that PostgreSQL already counts as published: a restart loses the last writes before the
// append-only file was flushed, and an empty Redis loses them all. The outbox still holds every event for seven days, so
// when the consumer meets another Redis run than the one it last saw, the events its group never processed are published
// again. Those that were not lost arrive twice, and consume() deduplicates them.
import { envelopeOfEntry, entriesOf } from './stream-entries.js';

/** @param {import('ioredis').Redis} redis */
async function runIdOf(redis) {
  return /run_id:(\w+)/.exec(await redis.info('server'))?.[1] ?? 'unknown';
}

/** Events waiting for a person in the dead-letter stream are not published again. @param {import('ioredis').Redis} redis @param {string} stream */
async function deadEventIds(redis, stream) {
  const entries = entriesOf(await redis.xrange(`${stream}:dlq`, '-', '+'));
  return entries.flatMap(([, fields]) => envelopeOfEntry(fields)?.eventId ?? []);
}

/**
 * @param {{ db: import('knex').Knex, redis: import('ioredis').Redis, stream: string, topic: string, group: string,
 *   eventTypes: string[], logger?: import('pino').Logger }} opts
 * @returns {() => Promise<void>} compares the Redis run with the last one seen, and requeues when it differs
 */
export function createStreamRecovery({ db, redis, stream, topic, group, eventTypes, logger }) {
  const seenRun = `${stream}:run:${group}`;
  return async () => {
    const run = await runIdOf(redis);
    if ((await redis.get(seenRun)) === run) return;
    const { rows } = await db.raw('SELECT credx_requeue_unprocessed_events(?, ?, ?, ?::uuid[]) AS n', [
      group,
      topic,
      eventTypes,
      await deadEventIds(redis, stream),
    ]);
    await redis.set(seenRun, run);
    if (rows[0].n > 0)
      logger?.warn(
        { stream, group, requeued: rows[0].n },
        'redis restarted or lost data: unprocessed events requeued',
      );
  };
}
