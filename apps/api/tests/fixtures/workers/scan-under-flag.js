// Test process (task 9): one scan through the real pool with a 16 MB heap limit and the climb worker, printing the
// outcome as JSON. Started by the test with and without --max-old-space-size, which also caps this whole process.
import { createScanPool } from '../../../src/modules/documents/pdf-scan.pool.js';

const pool = createScanPool({
  timeoutMs: 20_000,
  memoryMb: 16,
  maxConcurrent: 1,
  maxQueued: 0,
  workerUrl: new URL('./climb.js', import.meta.url),
});
const result = await pool.scan(Buffer.from('%PDF-1.4\n'));
process.stdout.write(JSON.stringify(result));
process.exit(0);
