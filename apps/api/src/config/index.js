// Configuration catalogue (12 Deployment architecture), parsed with Zod at start-up (NFR-SEC-02).
// A missing or invalid variable stops the process with an error that names the variable, never its value.
import { z } from 'zod';

const base64Key = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length >= 32, 'must be at least 32 bytes, base64-encoded');
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const int = (/** @type {number} */ def) => z.coerce.number().int().min(0).default(def);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  PORT: int(3000),
  TRUST_PROXY_HOPS: int(0),
  DATABASE_URL: z.string().min(1),
  // The worker's connection, as its own role credx_worker (finish run, task 7); the API never uses it.
  WORKER_DATABASE_URL: z.string().optional(),
  MONGO_URL: z.string().min(1),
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
  // Scoring (ADR-0019): the model registry directory (default apps/api/models) and the scorer time budget.
  MODEL_DIR: z.string().min(1).optional(),
  SCORE_BUDGET_MS: int(200),
  // PDF scan worker limits (R3-F-01): time per scan, V8 heap per worker, parallel scans, scans allowed to wait.
  PDF_SCAN_TIMEOUT_MS: z.coerce.number().int().min(1).default(5000),
  PDF_SCAN_MEMORY_MB: z.coerce.number().int().min(16).default(256),
  PDF_SCAN_CONCURRENCY: z.coerce.number().int().min(1).default(2),
  PDF_SCAN_QUEUE: int(16),
  // Uploads whose bodies may be read at once (each buffers up to 20 MB): beyond it, 503 (review round 2, finding 4).
  UPLOAD_CONCURRENCY: z.coerce.number().int().min(1).default(8),
});

/** @typedef {z.infer<typeof schema>} Config */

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
  return result.data;
}
