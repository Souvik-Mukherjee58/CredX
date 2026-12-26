// Worker-thread entry for the PDF scan (R3-F-01): runs the pure scan away from the API event loop. The pool
// (pdf-scan.pool.js) sets the time and memory limits and terminates this thread when the time runs out.
import { parentPort, workerData } from 'node:worker_threads';
import { scanPdf } from './pdf-scan.js';

/** @type {Uint8Array} */
const bytes = workerData.pdf;
parentPort?.postMessage(scanPdf(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)));
