// Test worker that allocates until it holds 64 MB, then reports that it got past the scan heap limit (task 9).
import { parentPort } from 'node:worker_threads';
import v8 from 'node:v8';

const keep = [];
while (v8.getHeapStatistics().used_heap_size < 64 * 1024 * 1024) keep.push(new Array(1e5).fill(keep.length));
parentPort?.postMessage({
  escaped: true,
  heldMb: Math.floor(v8.getHeapStatistics().used_heap_size / 1048576),
});
