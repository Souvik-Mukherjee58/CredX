// A gauge whose value is read from a store when Prometheus asks. A store that is down must cost its own metrics only.
import client from 'prom-client';
import { errorFields, quietly } from './logger.js';

/** Below Prometheus' own limit of 10 s for a scrape, so that the metrics that can be read arrive. */
const READ_LIMIT_MS = 5000;

/** @template T @param {Promise<T>} work @returns {Promise<T>} */
async function inTime(work) {
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  /** @type {Promise<never>} */
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('the store took too long to answer')), READ_LIMIT_MS);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Registers gauges that `read` fills. One that cannot be read has no value in that scrape: 0, or the value before,
 * would say that all is well.
 * @param {client.Registry} registry @param {import('pino').Logger} [logger]
 */
export function storeGauges(registry, logger) {
  const report = quietly();
  /**
   * @param {{ name: string, help: string, labelNames?: string[] }} options
   * @param {() => Promise<{ labels?: Record<string, string>, value: number }[]>} read
   */
  return (options, read) =>
    new client.Gauge({
      ...options,
      registers: [registry],
      async collect() {
        this.reset();
        if (!options.labelNames) this.remove(); // reset() leaves a gauge without labels at 0
        try {
          for (const { labels = {}, value } of await inTime(read())) this.set(labels, value);
        } catch (err) {
          report((suppressed) =>
            logger?.warn({ metric: options.name, err: errorFields(err), suppressed }, 'metric not read'),
          );
        }
      },
    });
}
/** @typedef {ReturnType<typeof storeGauges>} StoreGauge */
