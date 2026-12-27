// Runtime sink of the outbox relay (ADR-0020): one Redis Stream per topic, `events:<topic>`, until Kafka exists.
// The entry keeps the aggregate id as its key so consumers can preserve per-aggregate order.
import { SinkUnavailable } from './outbox.js';

/** What Redis answers to every write while it loads its data, is out of memory, is a replica or cannot save. */
const REFUSES_ALL = /^(LOADING|OOM|READONLY|MASTERDOWN|MISCONF|CLUSTERDOWN|TRYAGAIN)\b/;

/** An answer about this entry is a ReplyError; anything else means Redis was not reached. @param {unknown} err */
const isOutage = (err) =>
  err instanceof Error && (err.name !== 'ReplyError' || REFUSES_ALL.test(err.message));

/** @param {import('ioredis').Redis} redis @param {string} [prefix] stream name prefix (tests isolate their streams) @returns {import('./outbox.js').Sink} */
export function redisStreamSink(redis, prefix = 'events:') {
  return {
    async publish(topic, key, envelope) {
      const entry = ['key', key, 'eventId', envelope.eventId, 'envelope', JSON.stringify(envelope)];
      await redis.xadd(`${prefix}${topic}`, '*', ...entry).catch((err) => {
        throw isOutage(err) ? new SinkUnavailable('The event store is unavailable.', { cause: err }) : err;
      });
    },
  };
}
