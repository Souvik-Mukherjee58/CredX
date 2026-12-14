// API entry point.
import { loadConfig, ConfigError } from './config/index.js';
import { createLogger } from './platform/logger.js';
import { connectStores } from './platform/stores.js';
import { createApp } from './app.js';

async function main() {
  const config = loadConfig(process.env);
  const logger = createLogger({ level: config.LOG_LEVEL });
  const stores = await connectStores(config);
  const { app } = createApp({ ...stores, config, logger, clock: { now: () => new Date() } });
  const server = app.listen(config.PORT, () => logger.info({ port: config.PORT }, 'api listening'));
  const shutdown = () => server.close(() => stores.close().then(() => process.exit(0)));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  // Configuration may be invalid, so this logger uses fixed settings. ConfigError names variables, never values.
  const message = err instanceof ConfigError ? err.message : 'API failed to start';
  createLogger({ level: 'error' }).fatal(message);
  process.exit(1);
});
