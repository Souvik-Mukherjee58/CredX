// Worker thread for the start-up heap check (pdf-scan.limits.js): reports the heap limit it was given, in bytes.
import { parentPort } from 'node:worker_threads';
import v8 from 'node:v8';

parentPort?.postMessage(v8.getHeapStatistics().heap_size_limit);
