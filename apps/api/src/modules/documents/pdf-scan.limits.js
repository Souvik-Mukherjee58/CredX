// The PDF scan's worker heap limit (R3-F-01) holds only when Node runs without --max-old-space-size: that flag, from
// the command line or NODE_OPTIONS, is inherited by worker threads and replaces their resourceLimits, so a hostile file
// could grow a scan worker to the flag's size instead of PDF_SCAN_MEMORY_MB (finish run, task 9). The API checks both
// ways before it starts and refuses to start: the flag itself, and the heap limit a scan worker actually gets.
import { Worker } from 'node:worker_threads';

/** The V8 flag, in either spelling (dashes or underscores), with or without "=value". */
const HEAP_FLAG = /(^|\s)--max[-_]old[-_]space[-_]size(=|\s|$)/;
/** Young generation the scan worker is given (pdf-scan.pool.js); V8 adds about 1.5 times it to the heap limit. */
export const YOUNG_MB = 16;

export class ScanLimitError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ScanLimitError';
  }
}

/**
 * Where --max-old-space-size is set, if anywhere. @param {{ execArgv: string[], nodeOptions?: string }} p
 * @returns {'the command line' | 'NODE_OPTIONS' | null}
 */
export function heapFlagSource({ execArgv, nodeOptions }) {
  if (HEAP_FLAG.test(execArgv.join(' '))) return 'the command line';
  if (nodeOptions && HEAP_FLAG.test(nodeOptions)) return 'NODE_OPTIONS';
  return null;
}

/** The heap limit, in MB, that a worker started with the scan's resource limits gets. @param {number} memoryMb */
export function workerHeapLimitMb(memoryMb) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pdf-scan.heap-probe.js', import.meta.url), {
      resourceLimits: {
        maxOldGenerationSizeMb: memoryMb,
        maxYoungGenerationSizeMb: YOUNG_MB,
        stackSizeMb: 4,
      },
    });
    worker.once('message', (/** @type {number} */ bytes) => resolve(bytes / (1024 * 1024)));
    worker.once('error', reject);
  });
}

/**
 * Refuses the flag itself; needs no configuration, so it runs before anything else at start-up.
 * @param {{ execArgv?: string[], nodeOptions?: string }} [p]
 */
export function assertNoHeapFlag({
  execArgv = process.execArgv,
  nodeOptions = process.env.NODE_OPTIONS,
} = {}) {
  const source = heapFlagSource({ execArgv, nodeOptions });
  if (source)
    throw new ScanLimitError(
      `--max-old-space-size is set on ${source}: it overrides the PDF scan worker heap limit (PDF_SCAN_MEMORY_MB). ` +
        'Remove it and size the container instead.',
    );
}

/**
 * Refuses to start unless a scan worker's heap is really bounded by memoryMb (plus its young generation).
 * @param {{ memoryMb: number, execArgv?: string[], nodeOptions?: string,
 *   measure?: (memoryMb: number) => Promise<number> }} p
 */
export async function assertScanHeapLimit({
  memoryMb,
  execArgv = process.execArgv,
  nodeOptions = process.env.NODE_OPTIONS,
  measure = workerHeapLimitMb,
}) {
  assertNoHeapFlag({ execArgv, nodeOptions });
  const limitMb = await measure(memoryMb);
  if (limitMb > memoryMb + 2 * YOUNG_MB)
    throw new ScanLimitError(
      `a PDF scan worker gets a ${Math.ceil(limitMb)} MB heap, not the ${memoryMb} MB of PDF_SCAN_MEMORY_MB: ` +
        'a V8 heap flag overrides the worker limit. Remove it.',
    );
}
