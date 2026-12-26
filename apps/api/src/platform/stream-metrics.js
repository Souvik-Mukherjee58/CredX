// Event delivery metrics (finish run, task 10), read at scrape time because the worker has no HTTP port: per stream and
// consumer group, the failed attempts and dead-lettered entries the consumer counted (stream-consumer.js metricsKey),
// the entries still waiting in the dead-letter stream, the group's lag (entries not yet delivered) and pending entries
// (delivered, not acknowledged). Labels are the stream and group names only: no ids, no tenant, no personal data.
import client from 'prom-client';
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
      return { lag: Number(fields.lag ?? 0) || 0, pending: Number(fields.pending ?? 0) || 0 };
  }
  return { lag: 0, pending: 0 };
}

/**
 * @param {client.Registry} registry
 * @param {{ redis: import('ioredis').Redis, groups: WatchedGroup[] }} deps
 */
export function registerStreamMetrics(registry, { redis, groups }) {
  const labelNames = ['stream', 'group'];
  /** @param {string} name @param {string} help @param {(g: WatchedGroup) => Promise<number>} read */
  const gauge = (name, help, read) =>
    new client.Gauge({
      name,
      help,
      labelNames,
      registers: [registry],
      async collect() {
        for (const g of groups) this.set({ stream: g.stream, group: g.group }, await read(g));
      },
    });
  /** @param {WatchedGroup} g @param {'failed' | 'dead'} field */
  const counted = async (g, field) => Number(await redis.hget(metricsKey(g.stream, g.group), field)) || 0;
  /** @param {WatchedGroup} g */
  const info = async (g) => groupInfo(await redis.xinfo('GROUPS', g.stream).catch(() => []), g.group);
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
}
