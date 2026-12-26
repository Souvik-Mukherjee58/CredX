// Worker entry point (10 Event architecture, ADR-0020): the outbox relay, one pass per second; the submission
// consumer, which opens one underwriting case per submitted application; and the retention jobs, once a minute
// (retention.js, documents sweepOrphans). SIGTERM stops all three after the current pass.
// Several workers are safe: relay claims are serialized by a PostgreSQL advisory lock and leased rows are skipped, so
// per-aggregate order holds across relays (outbox.js claim); consumers share one Redis consumer group, each entry goes
// to one of them, and consume() deduplicates redeliveries (stream-consumer.js).
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { loadConfig, ConfigError } from './config/index.js';
import { createLogger } from './platform/logger.js';
import { connectStores } from './platform/stores.js';
import { createRelay } from './platform/outbox.js';
import { redisStreamSink } from './platform/outbox-sink.js';
import { createModules } from './modules.js';
import { createSubmissionConsumer } from './modules/underwriting/index.js';
import { purgePublishedOutbox, purgeExpiredIdempotency, trimStreams } from './platform/retention.js';

const MAINTENANCE_EVERY_MS = 60_000;
const ORPHAN_MIN_AGE_MS = 24 * 3600 * 1000;

/** Written after every relay pass; the compose health check requires it to be under 15 s old. */
const HEARTBEAT = process.env.WORKER_HEARTBEAT_FILE ?? '/tmp/worker-heartbeat';

/** @param {unknown} err */
const errFields = (err) => ({ name: err instanceof Error ? err.name : 'unknown' });

async function main() {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.LOG_LEVEL });
  // The worker connects as its own role (task 7), never as the API's: the relay and retention functions are its only.
  if (!config.WORKER_DATABASE_URL)
    throw new ConfigError(['WORKER_DATABASE_URL (the worker connects as the credx_worker role)']);
  const stores = await connectStores({ ...config, DATABASE_URL: config.WORKER_DATABASE_URL });
  const owner = `worker-${randomUUID()}`;
  const relay = createRelay({ db: stores.db, sink: redisStreamSink(stores.redis), owner });
  const modules = createModules({ ...stores, config, logger, clock: { now: () => new Date() } });
  // A blocking XREADGROUP holds its connection, so the consumer gets its own.
  const streamRedis = stores.redis.duplicate();
  const consumer = createSubmissionConsumer({
    db: stores.db,
    redis: streamRedis,
    logger,
    consumer: owner,
    service: modules.services.underwriting,
  });
  await consumer.ensureGroup();
  let running = true;
  /** When the consumer loop last finished a pass: liveness covers both loops (review round 1, finding 6). */
  let consumerAlive = Date.now();
  const stop = () => {
    running = false;
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  logger.info('outbox relay and submission consumer started');

  const relayLoop = async () => {
    while (running) {
      const published = await relay.tick().catch((err) => {
        logger.error({ err: errFields(err) }, 'outbox relay pass failed');
        return 0;
      });
      if (published > 0) logger.info({ published }, 'outbox events published');
      // Liveness for the container health check: a relay pass finished now and a consumer pass recently.
      if (Date.now() - consumerAlive < 15_000) writeFileSync(HEARTBEAT, String(Date.now()));
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  };
  const consumerLoop = async () => {
    while (running) {
      const counts = await consumer.tick().catch(async (err) => {
        logger.error({ err: errFields(err) }, 'submission consumer pass failed');
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return null;
      });
      consumerAlive = Date.now();
      if (counts && counts.done + counts.dead > 0)
        logger.info(
          { done: counts.done, dead: counts.dead, retry: counts.retry },
          'submitted applications processed',
        );
    }
  };
  /** @type {import('./modules/documents/documents-lifecycle.service.js').Position | null} */
  let sweepAfter = null;
  /** One retention pass; each job is bounded, batched and safe on several workers. */
  const maintain = async () => {
    const now = new Date();
    const outbox = await purgePublishedOutbox(stores.db, { now });
    const idempotency = await purgeExpiredIdempotency(stores.db, { now });
    const streams = await trimStreams(stores.redis, { now });
    const sweep = await modules.services.documents.sweepOrphans({
      now,
      minAgeMs: ORPHAN_MIN_AGE_MS,
      after: sweepAfter,
    });
    sweepAfter = sweep.after;
    logger.info(
      {
        outboxDeleted: outbox.deleted,
        idempotencyDeleted: idempotency.deleted,
        streamEntriesTrimmed: streams,
        orphansDeleted: sweep.deleted,
      },
      'retention pass finished',
    );
  };
  const maintenanceLoop = async () => {
    while (running) {
      await maintain().catch((err) => logger.error({ err: errFields(err) }, 'retention pass failed'));
      for (let waited = 0; running && waited < MAINTENANCE_EVERY_MS; waited += 1000)
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  };
  await Promise.all([relayLoop(), consumerLoop(), maintenanceLoop()]);
  streamRedis.disconnect();
  await stores.close();
  logger.info('worker stopped');
}

main().catch((err) => {
  const message = err instanceof ConfigError ? err.message : 'worker failed to start';
  createLogger({ level: 'error' }).fatal(message);
  process.exit(1);
});
