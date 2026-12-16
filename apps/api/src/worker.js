// Worker entry point: the outbox relay (10 Event architecture, ADR-0020). One pass per second; SIGTERM stops
// after the current pass. Several workers are safe: claims are serialized by a PostgreSQL advisory lock and leased rows
// are skipped, so per-aggregate order holds across relays (outbox.js claim).
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { loadConfig, ConfigError } from './config/index.js';
import { createLogger } from './platform/logger.js';
import { connectStores } from './platform/stores.js';
import { createRelay } from './platform/outbox.js';
import { redisStreamSink } from './platform/outbox-sink.js';

/** Written after every relay pass; the compose health check requires it to be under 15 s old. */
const HEARTBEAT = process.env.WORKER_HEARTBEAT_FILE ?? '/tmp/worker-heartbeat';

async function main() {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.LOG_LEVEL });
  const stores = await connectStores(config);
  const relay = createRelay({
    db: stores.db,
    sink: redisStreamSink(stores.redis),
    owner: `worker-${randomUUID()}`,
  });
  let running = true;
  const stop = () => {
    running = false;
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  logger.info('outbox relay started');
  while (running) {
    const published = await relay.tick().catch((err) => {
      logger.error({ err: { name: err?.name, code: err?.code } }, 'outbox relay pass failed');
      return 0;
    });
    if (published > 0) logger.info({ published }, 'outbox events published');
    // Liveness for the container health check: a pass finished recently.
    writeFileSync(HEARTBEAT, String(Date.now()));
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  await stores.close();
  logger.info('outbox relay stopped');
}

main().catch((err) => {
  const message = err instanceof ConfigError ? err.message : 'worker failed to start';
  createLogger({ level: 'error' }).fatal(message);
  process.exit(1);
});
