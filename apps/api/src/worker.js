// Worker entry point: the outbox relay (10 Event architecture, ADR-0020). One pass per second; SIGTERM stops
// after the current pass. Several workers are safe: rows are leased with FOR UPDATE SKIP LOCKED.
import { randomUUID } from 'node:crypto';
import { loadConfig, ConfigError } from './config/index.js';
import { createLogger } from './platform/logger.js';
import { connectStores } from './platform/stores.js';
import { createRelay } from './platform/outbox.js';
import { redisStreamSink } from './platform/outbox-sink.js';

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
      logger.error({ err: { name: err?.name, message: err?.message } }, 'outbox relay pass failed');
      return 0;
    });
    if (published > 0) logger.info({ published }, 'outbox events published');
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
