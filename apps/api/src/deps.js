// Shared dependency shape for the app, the modules and the worker (types only).
/**
 * @typedef {{
 *   config: import('./config/index.js').Config,
 *   db: import('knex').Knex,
 *   mongo: import('mongodb').Db,
 *   redis: import('ioredis').Redis,
 *   logger: import('pino').Logger,
 *   keyRing: import('./platform/crypto.js').KeyRing,
 *   tokens: import('./platform/tokens.js').TokenService,
 *   clock: { now: () => Date },
 *   isStopping?: () => boolean,
 *   queue?: { enqueue: (name: string, data: Record<string, unknown>, opts?: Record<string, unknown>) => Promise<void> },
 * }} AppDeps
 */

export {};
