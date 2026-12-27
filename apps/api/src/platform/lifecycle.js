// Start-up and graceful shutdown (12 Deployment architecture). On the first SIGTERM or SIGINT the process takes no new
// work, finishes what is in flight and closes the stores. A second signal cuts the remaining connections. Whatever
// happens, the process ends within its deadline, with a non-zero code when it had to be cut short.
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { errorFields } from './logger.js';

/** Waits `ms`, or until the signal aborts. @param {number} ms @param {AbortSignal} signal */
export const pause = (ms, signal) => sleep(ms, undefined, { signal }).catch(() => undefined);

const MAX_RETRY_MS = 10_000;

/**
 * Repeats `attempt` with growing pauses until it succeeds; false when the signal aborted first.
 * @param {() => Promise<unknown>} attempt @param {{ signal: AbortSignal, onError: (err: unknown) => void }} opts
 */
export async function retryUntilStopped(attempt, { signal, onError }) {
  for (let wait = 500; !signal.aborted; wait = Math.min(wait * 2, MAX_RETRY_MS)) {
    try {
      await attempt();
      return true;
    } catch (err) {
      onError(err);
    }
    await pause(wait, signal);
  }
  return false;
}

/**
 * Handles SIGTERM and SIGINT; call it before connecting to anything, so an early signal is not a crash.
 * @param {{ logger: import('pino').Logger, deadlineMs: number, stop: () => Promise<void>, force?: () => void }} opts
 */
export function stopOnSignal({ logger, deadlineMs, stop, force = () => undefined }) {
  let signals = 0;
  const onSignal = () => {
    signals += 1;
    if (signals === 2) {
      logger.warn('second stop signal: closing the remaining connections');
      force();
    }
    if (signals > 1) return;
    logger.info('stop signal received');
    setTimeout(() => {
      logger.fatal('shutdown took too long: stopping now');
      process.exit(1);
    }, deadlineMs);
    stop().then(
      () => process.exit(0),
      (err) => {
        logger.fatal({ err: errorFields(err) }, 'shutdown failed');
        process.exit(1);
      },
    );
  };
  process.on('SIGTERM', onSignal);
  process.on('SIGINT', onSignal);
}

/**
 * Listens, or rejects when it cannot (a port in use). `shutdown` stops accepting connections, lets requests in flight
 * finish for up to `graceMs`, then closes the stores; `force` cuts the connections at once.
 * @param {{ app: import('express').Express, port: number, close: () => Promise<void>, logger: import('pino').Logger,
 *   graceMs?: number }} opts
 */
export async function startServer({ app, port, close, logger, graceMs = 10_000 }) {
  const server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      server.off('error', reject);
      resolve(undefined);
    });
  });
  /** @type {Promise<void> | null} */
  let stopping = null;
  const force = () => server.closeAllConnections();

  function shutdown() {
    stopping ??= (async () => {
      logger.info('shutdown started: no new connections');
      const closed = new Promise((resolve) => server.close(() => resolve(undefined)));
      server.closeIdleConnections();
      const forced = setTimeout(force, graceMs);
      forced.unref();
      await closed;
      clearTimeout(forced);
      await close();
      logger.info('shutdown complete');
    })();
    return stopping;
  }

  const address = server.address();
  return {
    server,
    shutdown,
    force,
    port: typeof address === 'object' && address ? address.port : port,
  };
}
