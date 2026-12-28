// Configuration catalogue (12 Deployment architecture), parsed with Zod at start-up (NFR-SEC-02).
// A missing or invalid variable stops the process with an error that names the variable, never its value.
import { z } from 'zod';

const base64Key = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length >= 32, 'must be at least 32 bytes, base64-encoded');
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const int = (/** @type {number} */ def) => z.coerce.number().int().min(0).default(def);

/** The web client gives up on a request after 30 s: a request must stop waiting for a connection well before. */
const MAX_ACQUIRE_MS = 25_000;
/** A time limit in milliseconds; 0 would switch the limit off, so it is refused. @param {number} def */
const limitMs = (def) => z.coerce.number().int().min(1).default(def);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  PORT: int(3000),
  TRUST_PROXY_HOPS: int(0),
  DATABASE_URL: z.string().min(1),
  // The worker's connection, as its own role credx_worker; the API never uses it.
  WORKER_DATABASE_URL: z.string().optional(),
  // PostgreSQL time limits (ADR-0022): the API's are short, for a person waiting; the worker's allow batch statements.
  // Migrations and the audit check connect without any.
  DB_POOL_MAX: z.coerce.number().int().min(1).default(10),
  DB_CONNECT_TIMEOUT_MS: limitMs(3_000),
  DB_POOL_ACQUIRE_TIMEOUT_MS: limitMs(8_000).refine((ms) => ms <= MAX_ACQUIRE_MS),
  DB_STATEMENT_TIMEOUT_MS: limitMs(10_000),
  DB_LOCK_TIMEOUT_MS: limitMs(5_000),
  DB_IDLE_TX_TIMEOUT_MS: limitMs(20_000),
  WORKER_DB_CONNECT_TIMEOUT_MS: limitMs(5_000),
  WORKER_DB_POOL_ACQUIRE_TIMEOUT_MS: limitMs(30_000),
  WORKER_DB_STATEMENT_TIMEOUT_MS: limitMs(60_000),
  WORKER_DB_LOCK_TIMEOUT_MS: limitMs(10_000),
  WORKER_DB_IDLE_TX_TIMEOUT_MS: limitMs(60_000),
  MONGO_URL: z.string().min(1),
  // How long MongoDB may stay silent during an operation; the driver tries a second time.
  MONGO_SOCKET_TIMEOUT_MS: limitMs(30_000),
  MONGO_DB_NAME: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_SIGNING_KEY: base64Key,
  JWT_ISSUER: z.string().min(1),
  ACCESS_TOKEN_TTL_SECONDS: int(900),
  FIELD_ENCRYPTION_MASTER_KEY: base64Key,
  FIELD_ENCRYPTION_MASTER_KEY_ID: z.string().min(1),
  // Only during a master-key rotation: the key being retired, so DEKs it wrapped still open (key rotation runbook).
  FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY: base64Key.optional(),
  FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY_ID: z.string().min(1).optional(),
  BLIND_INDEX_MASTER_KEY: base64Key,
  CORS_ALLOWED_ORIGINS: z.string().min(1),
  REFRESH_COOKIE_NAME: z.string().default('credx_refresh'),
  COOKIE_SECURE: bool.default(true),
  WEB_BASE_URL: z.url(),
  PASSWORD_HASH_COST: z.coerce.number().int().min(4).max(15).default(12),
  AUTH_RATE_LIMIT_PER_MINUTE: int(10),
  REFRESH_RATE_LIMIT_PER_MINUTE: int(300),
  USER_RATE_LIMIT_PER_MINUTE: int(300),
  UPLOAD_RATE_LIMIT_PER_MINUTE: int(20),
  // From the stop signal to the end of the process; keep the container's own limit above it.
  SHUTDOWN_TIMEOUT_MS: limitMs(25_000),
  // Scoring (ADR-0019): the model registry directory (default apps/api/models) and the scorer time budget.
  MODEL_DIR: z.string().min(1).optional(),
  SCORE_BUDGET_MS: int(200),
  // PDF scan worker limits: time per scan, V8 heap per worker, parallel scans, scans allowed to wait.
  PDF_SCAN_TIMEOUT_MS: z.coerce.number().int().min(1).default(5000),
  PDF_SCAN_MEMORY_MB: z.coerce.number().int().min(16).default(256),
  PDF_SCAN_CONCURRENCY: z.coerce.number().int().min(1).default(2),
  PDF_SCAN_QUEUE: int(16),
  // Uploads whose bodies may be read at once (each buffers up to 20 MB): beyond it, 503.
  UPLOAD_CONCURRENCY: z.coerce.number().int().min(1).default(8),
  // Downloads under way at once (each holds its document, up to 20 MB, until it is sent): beyond it, 503. A reader that
  // takes nothing for the stall time is cut off.
  DOWNLOAD_CONCURRENCY: z.coerce.number().int().min(1).default(8),
  DOWNLOAD_STALL_TIMEOUT_MS: limitMs(30_000),
});

/** @typedef {z.infer<typeof schema>} Config */

/** @typedef {import('../platform/db.js').DatabaseLimits} DatabaseLimits */

/** @param {Config} c @returns {DatabaseLimits} */
export const apiDatabaseLimits = (c) => ({
  connectMs: c.DB_CONNECT_TIMEOUT_MS,
  acquireMs: c.DB_POOL_ACQUIRE_TIMEOUT_MS,
  statementMs: c.DB_STATEMENT_TIMEOUT_MS,
  lockMs: c.DB_LOCK_TIMEOUT_MS,
  idleTransactionMs: c.DB_IDLE_TX_TIMEOUT_MS,
});

/** @param {Config} c @returns {DatabaseLimits} */
export const workerDatabaseLimits = (c) => ({
  connectMs: c.WORKER_DB_CONNECT_TIMEOUT_MS,
  acquireMs: c.WORKER_DB_POOL_ACQUIRE_TIMEOUT_MS,
  statementMs: c.WORKER_DB_STATEMENT_TIMEOUT_MS,
  lockMs: c.WORKER_DB_LOCK_TIMEOUT_MS,
  idleTransactionMs: c.WORKER_DB_IDLE_TX_TIMEOUT_MS,
});

export class ConfigError extends Error {
  /** @param {string[]} variables */
  constructor(variables) {
    super(`Invalid or missing configuration: ${variables.join(', ')}`);
    this.name = 'ConfigError';
    this.variables = variables;
  }
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Config}
 */
export function loadConfig(env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => String(i.path[0])))];
    throw new ConfigError(names);
  }
  if (result.data.FIELD_ENCRYPTION_MASTER_KEY === result.data.BLIND_INDEX_MASTER_KEY) {
    throw new ConfigError(['BLIND_INDEX_MASTER_KEY']);
  }
  // A lock limit at or above the statement limit could never act.
  if (result.data.DB_LOCK_TIMEOUT_MS >= result.data.DB_STATEMENT_TIMEOUT_MS)
    throw new ConfigError(['DB_LOCK_TIMEOUT_MS']);
  if (result.data.WORKER_DB_LOCK_TIMEOUT_MS >= result.data.WORKER_DB_STATEMENT_TIMEOUT_MS)
    throw new ConfigError(['WORKER_DB_LOCK_TIMEOUT_MS']);
  return result.data;
}
