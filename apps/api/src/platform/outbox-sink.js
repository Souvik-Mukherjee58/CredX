// Runtime sink of the outbox relay (ADR-0020): one Redis Stream per topic, `events:<topic>`, until Kafka exists.
// The entry keeps the aggregate id as its key so consumers can preserve per-aggregate order.

/** @param {import('ioredis').Redis} redis @param {string} [prefix] stream name prefix (tests isolate their streams) @returns {import('./outbox.js').Sink} */
export function redisStreamSink(redis, prefix = 'events:') {
  return {
    async publish(topic, key, envelope) {
      await redis.xadd(
        `${prefix}${topic}`,
        '*',
        'key',
        key,
        'eventId',
        envelope.eventId,
        'envelope',
        JSON.stringify(envelope),
      );
    },
  };
}
