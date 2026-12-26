// R3-F-01: the PDF scan runs in worker threads with a hard time limit, a heap limit and bounded concurrency. A worker
// that never answers is terminated, one that runs out of memory refuses the file, and the event loop stays free.
import { createScanPool } from '../../src/modules/documents/pdf-scan.pool.js';
import { scanPdf } from '../../src/modules/documents/pdf-scan.js';
import { until } from '../helpers/waits.js';

const fixture = (/** @type {string} */ name) => new URL(`../fixtures/workers/${name}.js`, import.meta.url);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF\n', 'latin1');
const base = { timeoutMs: 5000, memoryMb: 64, maxConcurrent: 2, maxQueued: 4 };

/**
 * Resolves when every worker thread of the pool has exited; bounded by the test timeout only (task 6: no fixed limit).
 * @param {ReturnType<typeof createScanPool>} pool
 */
async function drained(pool) {
  await until(() => pool.stats().live === 0);
  return pool.stats();
}

describe('R3-F-01 PDF scan worker pool', () => {
  it('gives the same answer as the pure scan, on a worker thread', async () => {
    const pool = createScanPool(base);
    expect(await pool.scan(PDF)).toEqual(scanPdf(PDF));
    expect(await drained(pool)).toEqual({ running: 0, queued: 0, live: 0 });
  });

  it('terminates a worker that runs past the time limit, refuses the file, and keeps the event loop free', async () => {
    const pool = createScanPool({ ...base, timeoutMs: 300, workerUrl: fixture('spin') });
    // Timer callbacks that ran on the main thread while the worker was spinning: a scan on the main thread would let
    // none run until it ended. A count of events, not a measured gap, so a slow machine cannot fail it.
    let ticksWhileScanning = 0;
    const ticker = setInterval(() => {
      if (pool.stats().running > 0) ticksWhileScanning += 1;
    }, 10);
    const started = performance.now();
    const result = await pool.scan(PDF);
    clearInterval(ticker);
    // The fixture never answers, so only the time limit can end the scan; a lower bound, robust on a slow machine.
    expect(result.refused).toBe('timed out');
    expect(performance.now() - started).toBeGreaterThanOrEqual(295);
    expect(ticksWhileScanning).toBeGreaterThan(1);
    expect(await drained(pool)).toEqual({ running: 0, queued: 0, live: 0 });
  });

  it('refuses the file when the worker exhausts its heap limit, without harming the process', async () => {
    const pool = createScanPool({ ...base, memoryMb: 16, timeoutMs: 20_000, workerUrl: fixture('hog') });
    expect((await pool.scan(PDF)).refused).toBe('too complex');
    expect(await drained(pool)).toEqual({ running: 0, queued: 0, live: 0 });
  });

  it('a scanner error fails closed: the scan rejects and the slot is freed', async () => {
    const pool = createScanPool({ ...base, workerUrl: fixture('crash') });
    await expect(pool.scan(PDF)).rejects.toThrow('scanner bug');
    expect(await drained(pool)).toEqual({ running: 0, queued: 0, live: 0 });
  });

  it('bounds concurrency and the queue: never more than maxConcurrent threads; a full queue is 503', async () => {
    const pool = createScanPool({
      ...base,
      timeoutMs: 400,
      maxConcurrent: 2,
      maxQueued: 2,
      workerUrl: fixture('spin'),
    });
    let peak = 0;
    const watch = setInterval(() => {
      peak = Math.max(peak, pool.stats().live);
    }, 5);
    const scans = Array.from({ length: 4 }, () => pool.scan(PDF));
    await expect(pool.scan(PDF)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    const results = await Promise.all(scans);
    clearInterval(watch);
    expect(results.map((r) => r.refused)).toEqual(['timed out', 'timed out', 'timed out', 'timed out']);
    expect(peak).toBeLessThanOrEqual(2);
    expect(await drained(pool)).toEqual({ running: 0, queued: 0, live: 0 });
  });
});
