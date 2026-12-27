// Runs the PDF scan in worker threads, so a hostile upload can never block the API event loop:
// - one short-lived worker per scan, with a V8 heap limit (memoryMb); running out of memory refuses the file;
// - a hard time limit (timeoutMs): the worker is terminated and the file refused as 'timed out';
// - bounded concurrency (maxConcurrent) with a bounded wait queue (maxQueued); a full queue is 503 with Retry-After,
//   so a burst of uploads cannot pile up threads or memory.
// Every refusal fails closed: a file the scan could not finish is never stored.
import { Worker } from 'node:worker_threads';
import { AppError } from '@credx/contracts/errors';
import { YOUNG_MB } from './pdf-scan.limits.js';

/** @typedef {import('./pdf-scan.js').ScanResult} ScanResult */
/**
 * @typedef {{ timeoutMs: number, memoryMb: number, maxConcurrent: number, maxQueued: number, workerUrl?: URL }} PoolOptions
 */

export const DEFAULT_WORKER = new URL('./pdf-scan.worker.js', import.meta.url);

/** @param {import('./pdf-scan.js').Reason} refused @returns {ScanResult} */
const refusal = (refused) => ({ activeContent: [], pages: 0, refused, detail: '' });

/** @param {PoolOptions} opts */
export function createScanPool({
  timeoutMs,
  memoryMb,
  maxConcurrent,
  maxQueued,
  workerUrl = DEFAULT_WORKER,
}) {
  let running = 0;
  let live = 0;
  /** @type {(() => void)[]} */
  const waiting = [];

  /** A slot: free now, handed over by release(), or refused when the queue is full. @returns {Promise<void>} */
  function acquire() {
    if (running < maxConcurrent) {
      running += 1;
      return Promise.resolve();
    }
    if (waiting.length >= maxQueued)
      return Promise.reject(
        new AppError('SERVICE_UNAVAILABLE', 'Too many uploads are being checked; retry shortly.'),
      );
    return new Promise((resolve) => waiting.push(resolve));
  }

  function release() {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }

  /**
   * One worker: `result` settles with the scan or a refusal; `exited` resolves when the thread is gone.
   * @param {Buffer} pdf @returns {{ result: Promise<ScanResult>, exited: Promise<void> }}
   */
  function runOne(pdf) {
    /** @type {() => void} */
    let onExit = () => undefined;
    const exited = new Promise((resolve) => {
      onExit = () => resolve(undefined);
    });
    const result = new Promise((resolve, reject) => {
      /** @type {Worker} */
      let worker;
      try {
        worker = new Worker(workerUrl, {
          workerData: { pdf: new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength) },
          resourceLimits: {
            maxOldGenerationSizeMb: memoryMb,
            maxYoungGenerationSizeMb: YOUNG_MB,
            stackSizeMb: 4,
          },
        });
      } catch (err) {
        onExit(); // no thread was started, so its slot is free at once
        reject(err);
        return;
      }
      live += 1;
      let settled = false;
      /** @param {() => void} settle */
      const finish = (settle) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        settle();
      };
      const timer = setTimeout(() => {
        finish(() => resolve(refusal('timed out')));
        worker.terminate().catch(() => undefined);
      }, timeoutMs);
      worker.once('message', (/** @type {ScanResult} */ result) => finish(() => resolve(result)));
      worker.once('error', (err) => {
        const oom = 'code' in err && err.code === 'ERR_WORKER_OUT_OF_MEMORY';
        finish(() => (oom ? resolve(refusal('too complex')) : reject(err)));
      });
      worker.once('exit', () => {
        live -= 1;
        onExit();
        finish(() => reject(new Error('PDF scan worker exited without a result')));
      });
    });
    return { result, exited };
  }

  return {
    /** Scans one PDF within the limits. @param {Buffer} pdf @returns {Promise<ScanResult>} */
    async scan(pdf) {
      await acquire();
      const run = runOne(pdf);
      // The slot is freed when the thread has exited, not when the answer arrives, so a terminated worker that is
      // still shutting down never runs beside maxConcurrent new ones.
      run.exited.then(release);
      return run.result;
    },
    /** Running scans, queued scans and live worker threads (tests and metrics). */
    stats: () => ({ running, queued: waiting.length, live }),
  };
}
/** @typedef {ReturnType<typeof createScanPool>} ScanPool */
