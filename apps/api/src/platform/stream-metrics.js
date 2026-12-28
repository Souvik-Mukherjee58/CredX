// Event delivery metrics, read at scrape time because the worker has no HTTP port: per stream and
// consumer group, the failed attempts and dead-lettered entries the consumer counted (stream-consumer.js metricsKey),
// the entries still waiting in the dead-letter stream, the group's lag (entries not yet delivered) and pending entries
// (delivered, not acknowledged). Labels are the stream and group names only: no ids, no tenant, no personal data.
import { metricsKey } from './stream-consumer.js';

/** @typedef {{ stream: string, group: string }} WatchedGroup */

/** Lag and pending of one group from XINFO GROUPS (flat field lists), or zeros when the group is missing. @param {unknown} reply @param {string} group */
export function groupInfo(reply, group) {
  const groups = Array.isArray(reply) ? reply : [];
  for (const g of groups) {
    if (!Array.isArray(g)) continue;
    /** @type {Record<string, unknown>} */
    const fields = {};
    for (let i = 0; i + 1 < g.length; i += 2) fields[String(g[i])] = g[i + 1];
    if (fields.name === group)
      return {
        lag: Number(fields.lag) || 0,
        pending: Number(fields.pending) || 0,
        lastDelivered: String(fields['last-delivered-id'] ?? '0-0'),
      };
  }
  return { lag: 0, pending: 0, lastDelivered: null };
}

/**
 * XINFO GROUPS of a stream; none when the stream does not exist yet, which Redis answers with an error.
 * @param {import('ioredis').Redis} redis @param {string} stream
 */
const groupsOf = (redis, stream) =>
  redis.xinfo('GROUPS', stream).catch((err) => {
    if (err instanceof Error && err.message.includes('no such key')) return [];
    throw err;
  });

/** When Redis wrote an entry, from its id. @param {string} id */
const writtenAt = (id) => Number(id.split('-')[0]);

/**
 * How long the oldest entry the group has not finished has been in the stream: the oldest one delivered and not
 * acknowledged, or the first one not delivered yet. 0 when nothing waits. Measured on the clock that wrote the ids.
 * @param {import('ioredis').Redis} redis @param {WatchedGroup} g
 */
export async function oldestUnprocessedAge(redis, g) {
  const { lastDelivered } = groupInfo(await groupsOf(redis, g.stream), g.group);
  if (lastDelivered === null) return 0;
  const pending = await redis.xpending(g.stream, g.group);
  const undelivered = await redis.xrange(g.stream, `(${lastDelivered}`, '+', 'COUNT', 1);
  const waiting = [pending[1], undelivered[0]?.[0]].filter((id) => typeof id === 'string').map(writtenAt);
  if (waiting.length === 0) return 0;
  const [seconds, micros] = (await redis.time()).map(Number);
  return Math.max(seconds + micros / 1e6 - Math.min(...waiting) / 1000, 0);
}

/**
 * @param {import('./store-gauge.js').StoreGauge} storeGauge
 * @param {{ redis: import('ioredis').Redis, groups: WatchedGroup[] }} deps
 */
export function registerStreamMetrics(storeGauge, { redis, groups }) {
  const labelNames = ['stream', 'group'];
  /** @param {string} name @param {string} help @param {(g: WatchedGroup) => Promise<number>} read */
  const gauge = (name, help, read) =>
    storeGauge({ name, help, labelNames }, () =>
      Promise.all(
        groups.map(async (g) => ({ labels: { stream: g.stream, group: g.group }, value: await read(g) })),
      ),
    );
  /** @param {WatchedGroup} g @param {'failed' | 'dead'} field */
  const counted = async (g, field) => Number(await redis.hget(metricsKey(g.stream, g.group), field)) || 0;
  /** @param {WatchedGroup} g */
  const info = async (g) => groupInfo(await groupsOf(redis, g.stream), g.group);
  gauge(
    'credx_stream_failed_messages',
    'Handler attempts that failed and will be retried, since the stream was created',
    (g) => counted(g, 'failed'),
  );
  gauge(
    'credx_stream_dead_lettered_messages',
    'Entries moved to the dead-letter stream, since the stream was created',
    (g) => counted(g, 'dead'),
  );
  gauge('credx_stream_dead_letters_waiting', 'Entries now in the dead-letter stream', async (g) =>
    redis.xlen(`${g.stream}:dlq`),
  );
  gauge(
    'credx_stream_consumer_lag',
    'Entries of the stream not yet delivered to the group',
    async (g) => (await info(g)).lag,
  );
  gauge(
    'credx_stream_consumer_pending',
    'Entries delivered to the group and not yet acknowledged',
    async (g) => (await info(g)).pending,
  );
  gauge(
    'credx_stream_oldest_unprocessed_age_seconds',
    'Age of the oldest entry the group has not finished handling; alert above 60 s',
    (g) => oldestUnprocessedAge(redis, g),
  );
}
