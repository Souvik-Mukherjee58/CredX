// Graceful shutdown (12 Deployment architecture; quality run 2.12): on SIGTERM the server stops accepting
// connections, lets requests in flight finish (up to `graceMs`), closes idle keep-alive connections, then closes
// the stores. A second signal or the grace timeout forces the remaining connections closed.
import http from 'node:http';

/**
 * @param {{ app: import('express').Express, port: number, close: () => Promise<void>, logger: import('pino').Logger,
 *   graceMs?: number }} opts
 */
export async function startServer({ app, port, close, logger, graceMs = 10_000 }) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(port, () => resolve(undefined)));
  /** @type {Promise<void> | null} */
  let stopping = null;

  function shutdown() {
    stopping ??= (async () => {
      logger.info('shutdown started: no new connections');
      const closed = new Promise((resolve) => server.close(() => resolve(undefined)));
      server.closeIdleConnections();
      const force = setTimeout(() => server.closeAllConnections(), graceMs);
      force.unref();
      await closed;
      clearTimeout(force);
      await close();
      logger.info('shutdown complete');
    })();
    return stopping;
  }

  const address = server.address();
  return { server, shutdown, port: typeof address === 'object' && address ? address.port : port };
}
