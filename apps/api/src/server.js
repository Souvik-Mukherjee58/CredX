// API entry point.
import { loadConfig, ConfigError } from './config/index.js';
import { createLogger } from './platform/logger.js';
import { connectStores } from './platform/stores.js';
import { createApp } from './app.js';
import { startServer } from './platform/lifecycle.js';
import { assertNoHeapFlag, assertScanHeapLimit, ScanLimitError } from './modules/documents/index.js';

async function main() {
  assertNoHeapFlag(); // first, before the configuration: the flag needs none to be refused (task 9)
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.LOG_LEVEL });
  // Before anything connects: a V8 heap flag would lift the PDF scan worker's heap limit (task 9).
  await assertScanHeapLimit({ memoryMb: config.PDF_SCAN_MEMORY_MB });
  const stores = await connectStores(config);
  const { app } = createApp({ ...stores, config, logger, clock: { now: () => new Date() } });
  const { shutdown } = await startServer({ app, port: config.PORT, close: stores.close, logger });
  logger.info({ port: config.PORT }, 'api listening');
  const stop = () => {
    shutdown().then(() => process.exit(0));
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((err) => {
  // Configuration may be invalid, so this logger uses fixed settings. ConfigError names variables, never values.
  const named = err instanceof ConfigError || err instanceof ScanLimitError;
  const message = named ? err.message : 'API failed to start';
  createLogger({ level: 'error' }).fatal(message);
  process.exit(1);
});
