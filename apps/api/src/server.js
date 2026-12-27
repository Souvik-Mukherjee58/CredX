// API entry point.
import { loadConfig, ConfigError } from './config/index.js';
import { createLogger, errorFields } from './platform/logger.js';
import { connectStores } from './platform/stores.js';
import { createApp } from './app.js';
import { startServer, stopOnSignal } from './platform/lifecycle.js';
import { assertNoHeapFlag, assertScanHeapLimit, ScanLimitError } from './modules/documents/index.js';

async function main() {
  assertNoHeapFlag(); // first, before the configuration: the flag needs none to be refused
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.LOG_LEVEL });
  let stopping = false;
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */
  let running = null;

  async function start() {
    // Before anything connects: a V8 heap flag would lift the PDF scan worker's heap limit.
    await assertScanHeapLimit({ memoryMb: config.PDF_SCAN_MEMORY_MB });
    const stores = await connectStores(config, { logger });
    if (stopping) return stores.close();
    const { app } = createApp({
      ...stores,
      config,
      logger,
      clock: { now: () => new Date() },
      isStopping: () => stopping,
    });
    try {
      running = await startServer({ app, port: config.PORT, close: stores.close, logger });
    } catch (err) {
      logger.fatal({ port: config.PORT, err: errorFields(err) }, 'cannot listen on the port');
      await stores.close();
      process.exit(1);
    }
    logger.info({ port: config.PORT }, 'api listening');
    return undefined;
  }

  /** @type {Promise<void>} */
  let started = Promise.resolve();
  stopOnSignal({
    logger,
    deadlineMs: config.SHUTDOWN_TIMEOUT_MS,
    stop: async () => {
      stopping = true;
      await started;
      await running?.shutdown();
    },
    force: () => running?.force(),
  });
  started = start();
  await started;
}

main().catch((err) => {
  // Configuration may be invalid, so this logger uses fixed settings. ConfigError names variables, never values.
  const named = err instanceof ConfigError || err instanceof ScanLimitError;
  const message = named ? err.message : 'API failed to start';
  createLogger({ level: 'error' }).fatal(message);
  process.exit(1);
});
