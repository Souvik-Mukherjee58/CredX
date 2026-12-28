// Connections to the three stores plus the key ring and token service, built from configuration.
import { MongoClient } from 'mongodb';
import { Redis } from 'ioredis';
import { apiDatabaseLimits } from '../config/index.js';
import { createDb } from './db.js';
import { createKeyRing } from './crypto.js';
import { errorFields, quietly } from './logger.js';
import { retryUntilStopped } from './lifecycle.js';
import { createTokenService } from './tokens.js';

/**
 * The retiring master key during a rotation, or undefined. Both variables or neither (a half-set pair is refused).
 * @param {import('../config/index.js').Config} config
 */
export function previousKey(config) {
  const key = config.FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY;
  const keyId = config.FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY_ID;
  if (!key && !keyId) return undefined;
  if (!key || !keyId)
    throw new Error('Set both FIELD_ENCRYPTION_PREVIOUS_MASTER_KEY and its _ID, or neither');
  if (keyId === config.FIELD_ENCRYPTION_MASTER_KEY_ID)
    throw new Error('The previous master key id equals the current one');
  return { key: Buffer.from(key, 'base64').subarray(0, 32), keyId };
}

const REDIS_READY_TIMEOUT_MS = 5000;
/** A command without an answer for this long: the connection is dead, and is opened again. Longer than any blocking read. */
const REDIS_SILENCE_MS = 5000;

/**
 * Waits until Redis is ready, so the first requests do not race the connection: the public auth routes refuse with 503
 * when Redis does not answer within 250 ms. Bounded: with Redis down the process still starts and /readyz reports it.
 * @param {import('ioredis').Redis} redis @returns {Promise<void>}
 */
function redisReady(redis) {
  return new Promise((resolve) => {
    if (redis.status === 'ready') {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      redis.off('ready', done);
      resolve();
    };
    const timer = setTimeout(done, REDIS_READY_TIMEOUT_MS);
    redis.once('ready', done);
  });
}

/**
 * Reports connection errors, and the recovery. Without a listener ioredis prints each one to the console.
 * @param {import('ioredis').Redis} redis @param {import('pino').Logger} [logger]
 */
export function reportRedisErrors(redis, logger) {
  const report = quietly();
  let failing = false;
  redis.on('error', (err) => {
    failing = true;
    report((suppressed) =>
      logger?.warn({ store: 'redis', err: errorFields(err), suppressed }, 'redis connection error'),
    );
  });
  redis.on('ready', () => {
    if (failing) logger?.info({ store: 'redis' }, 'redis connection restored');
    failing = false;
  });
}

/**
 * Connects to MongoDB; with MongoDB down the process still starts, and /readyz reports it. The driver opens a lost
 * connection again by itself, but not one whose first attempt failed, so that attempt is repeated until it succeeds.
 * @param {MongoClient} client @param {AbortSignal} signal @param {import('pino').Logger} [logger]
 * @returns {Promise<void>} once the first attempt has ended, either way
 */
function connectMongo(client, signal, logger) {
  return new Promise((resolve) => {
    let failed = false;
    void retryUntilStopped(() => client.connect(), {
      signal,
      onError(err) {
        failed = true;
        if (!signal.aborted)
          logger?.warn({ store: 'mongo', err: errorFields(err) }, 'mongo connection error: trying again');
        resolve();
      },
    }).then((connected) => {
      if (connected && signal.aborted) return client.close();
      if (connected && failed) logger?.info({ store: 'mongo' }, 'mongo connection restored');
      return resolve();
    });
  });
}

/**
 * @param {import('../config/index.js').Config} config
 * @param {{ limits?: import('./db.js').DatabaseLimits, logger?: import('pino').Logger }} [opts] the API's limits unless given
 */
export async function connectStores(config, { limits = apiDatabaseLimits(config), logger } = {}) {
  const db = createDb(config.DATABASE_URL, config.DB_POOL_MAX, limits, logger);
  const mongoClient = new MongoClient(config.MONGO_URL, {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: config.MONGO_SOCKET_TIMEOUT_MS,
  });
  const closing = new AbortController();
  await connectMongo(mongoClient, closing.signal, logger);
  const redis = new Redis(config.REDIS_URL, {
    maxRetriesPerRequest: 3,
    lazyConnect: false,
    socketTimeout: REDIS_SILENCE_MS,
  });
  reportRedisErrors(redis, logger);
  await redisReady(redis);
  const keyRing = createKeyRing({
    masterKey: Buffer.from(config.FIELD_ENCRYPTION_MASTER_KEY, 'base64').subarray(0, 32),
    masterKeyId: config.FIELD_ENCRYPTION_MASTER_KEY_ID,
    blindIndexKey: Buffer.from(config.BLIND_INDEX_MASTER_KEY, 'base64'),
    previous: previousKey(config),
  });
  const tokens = createTokenService({
    key: config.JWT_SIGNING_KEY,
    issuer: config.JWT_ISSUER,
    ttlSeconds: config.ACCESS_TOKEN_TTL_SECONDS,
  });
  return {
    db,
    mongoClient,
    mongo: mongoClient.db(config.MONGO_DB_NAME),
    redis,
    keyRing,
    tokens,
    async close() {
      closing.abort();
      // quit() waits for a reply that never comes when Redis is unreachable; disconnect() then.
      const redisDone = redis.status === 'ready' ? redis.quit() : Promise.resolve(redis.disconnect());
      await Promise.allSettled([db.destroy(), mongoClient.close(), redisDone]);
    },
  };
}
