// Connections to the three stores plus the key ring and token service, built from configuration.
import { MongoClient } from 'mongodb';
import { Redis } from 'ioredis';
import { createDb } from './db.js';
import { createKeyRing } from './crypto.js';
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

/** @param {import('../config/index.js').Config} config */
export async function connectStores(config) {
  const db = createDb(config.DATABASE_URL);
  const mongoClient = new MongoClient(config.MONGO_URL, { serverSelectionTimeoutMS: 5000 });
  await mongoClient.connect();
  const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 3, lazyConnect: false });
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
      // quit() waits for a reply that never comes when Redis is unreachable; disconnect() then.
      const redisDone = redis.status === 'ready' ? redis.quit() : Promise.resolve(redis.disconnect());
      await Promise.allSettled([db.destroy(), mongoClient.close(), redisDone]);
    },
  };
}
