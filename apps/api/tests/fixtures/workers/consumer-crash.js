// Test process: the real submission consumer, killed with SIGKILL at one point of handling an entry (CRASH_AT):
// 'before_commit' (inside the transaction, after the case insert) or 'before_ack' (after the commit, before XACK).
// A hard kill: no cleanup, no rollback by the process, no acknowledgement. Env: the test environment plus STREAM_PREFIX,
// GROUP and CRASH_AT.
import { loadConfig } from '../../../src/config/index.js';
import { createLogger } from '../../../src/platform/logger.js';
import { connectStores } from '../../../src/platform/stores.js';
import { createModules } from '../../../src/modules.js';
import { createSubmissionConsumer } from '../../../src/modules/underwriting/index.js';

const config = loadConfig(process.env);
const logger = createLogger({ level: 'silent' });
// As the worker does: its own role (task 7).
const stores = await connectStores({ ...config, DATABASE_URL: config.WORKER_DATABASE_URL ?? '' });
const modules = createModules({ ...stores, config, logger, clock: { now: () => new Date() } });
const kill = () => {
  process.kill(process.pid, 'SIGKILL');
};
const at = process.env.CRASH_AT;
const consumer = createSubmissionConsumer({
  db: stores.db,
  redis: stores.redis.duplicate(),
  consumer: 'doomed-consumer',
  service: modules.services.underwriting,
  prefix: process.env.STREAM_PREFIX,
  group: process.env.GROUP,
  blockMs: 100,
  hooks: at === 'before_commit' ? { beforeCommit: kill } : { beforeAck: kill },
});
await consumer.ensureGroup();
await consumer.tick();
// Reaching here means no entry was handled: exit with a distinct code so the test can tell.
process.exit(3);
