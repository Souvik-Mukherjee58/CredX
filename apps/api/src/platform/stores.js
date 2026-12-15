// Connections to the three stores plus the key ring and token service, built from configuration.
import { MongoClient } from 'mongodb';
import { Redis } from 'ioredis';
import { createDb } from './db.js';
import { createKeyRing } from './crypto.js';
import { createTokenService } from './tokens.js';

/** @param {import('../config/index.js').Config} config */
export async function connectStores(config) {
  const db = createDb(config.DATABASE_URL);
  const mongoClient = new MongoClient(config.MONGO_URL, { serverSelectionTimeoutMS: 5000 });
  await mongoClient.connect();
  const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 3, lazyConnect: false });
  const keyRing = createKeyRing({
    masterKey: Buffer.from(config.FIELD_ENCRYPTION_MASTER_KEY, 'base64').subarray(0, 32),
    masterKeyId: config.FIELD_ENCRYPTION_MASTER_KEY_ID,
    blindIndexKey: Buffer.from(config.BLIND_INDEX_MASTER_KEY, 'base64'),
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
