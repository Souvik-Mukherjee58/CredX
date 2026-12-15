// Field encryption (AES-256-GCM), envelope encryption of per-tenant data keys, and blind indexes
// (HMAC-SHA256 with an HKDF-derived per-tenant key). Privacy and consent, "Encryption and keys"; NFR-SEC-08.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

const VERSION = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/**
 * Format: version byte | key-id length byte | key id (utf8) | nonce | ciphertext | tag.
 * @param {Buffer} plaintext @param {Buffer} key @param {string} keyId @returns {Buffer}
 */
export function seal(plaintext, key, keyId) {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const id = Buffer.from(keyId, 'utf8');
  return Buffer.concat([Buffer.from([VERSION, id.length]), id, nonce, ct, cipher.getAuthTag()]);
}

/** @param {Buffer} sealed @returns {{ keyId: string, nonce: Buffer, ct: Buffer, tag: Buffer }} */
export function parseSealed(sealed) {
  if (sealed[0] !== VERSION) throw new Error('Unsupported ciphertext version');
  const idLen = sealed[1];
  const keyId = sealed.subarray(2, 2 + idLen).toString('utf8');
  const nonceStart = 2 + idLen;
  const nonce = sealed.subarray(nonceStart, nonceStart + NONCE_BYTES);
  const ct = sealed.subarray(nonceStart + NONCE_BYTES, sealed.length - TAG_BYTES);
  const tag = sealed.subarray(sealed.length - TAG_BYTES);
  return { keyId, nonce, ct, tag };
}

/** @param {Buffer} sealed @param {Buffer} key @returns {Buffer} */
export function open(sealed, key) {
  const { nonce, ct, tag } = parseSealed(sealed);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

export class UnknownKeyError extends Error {
  /** @param {string} keyId */
  constructor(keyId) {
    super(`No master key with id ${keyId} is configured`);
    this.name = 'UnknownKeyError';
  }
}

/**
 * Key ring for one process: master key (wraps tenant DEKs), an optional previous master key (still opens DEKs wrapped
 * before a rotation), blind-index master key, and a short-lived DEK cache. New DEKs are always wrapped with the
 * current master key; a wrapped DEK is opened with the key its key id names (key rotation runbook).
 * @param {{ masterKey: Buffer, masterKeyId: string, blindIndexKey: Buffer, previous?: { key: Buffer, keyId: string },
 *   cacheMs?: number, now?: () => number }} opts
 */
export function createKeyRing({
  masterKey,
  masterKeyId,
  blindIndexKey,
  previous,
  cacheMs = 5 * 60 * 1000,
  now = Date.now,
}) {
  /** @type {Map<string, { dek: Buffer, expires: number }>} */
  const cache = new Map();
  /** @param {Buffer} wrapped */
  const masterFor = (wrapped) => {
    const { keyId } = parseSealed(wrapped);
    if (keyId === masterKeyId) return masterKey;
    if (previous && keyId === previous.keyId) return previous.key;
    throw new UnknownKeyError(keyId);
  };
  return {
    masterKeyId,
    /** @returns {{ dek: Buffer, wrapped: Buffer, keyId: string }} */
    newTenantKey() {
      const dek = randomBytes(32);
      return { dek, wrapped: seal(dek, masterKey, masterKeyId), keyId: masterKeyId };
    },
    /** @param {string} orgId @param {Buffer} wrapped @returns {Buffer} */
    unwrap(orgId, wrapped) {
      const hit = cache.get(orgId);
      if (hit && hit.expires > now()) return hit.dek;
      const dek = open(wrapped, masterFor(wrapped));
      cache.set(orgId, { dek, expires: now() + cacheMs });
      return dek;
    },
    /** @param {string} orgId @param {string} normalized @returns {Buffer} 32-byte blind index */
    blindIndex(orgId, normalized) {
      const key = Buffer.from(
        hkdfSync('sha256', blindIndexKey, Buffer.from(orgId), 'credx-blind-index-v1', 32),
      );
      return createHmac('sha256', key).update(normalized, 'utf8').digest();
    },
    /** Opens a wrapped DEK without caching it (key rotation). @param {Buffer} wrapped @returns {Buffer} */
    openDek(wrapped) {
      return open(wrapped, masterFor(wrapped));
    },
    /** Wraps a DEK with the current master key (key rotation). @param {Buffer} dek */
    wrapDek(dek) {
      return { wrapped: seal(dek, masterKey, masterKeyId), keyId: masterKeyId };
    },
    clearCache() {
      cache.clear();
    },
  };
}
/** @typedef {ReturnType<typeof createKeyRing>} KeyRing */
