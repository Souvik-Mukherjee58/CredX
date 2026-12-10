// UUIDv7 (time-ordered) ids generated in the application (07 conventions). Built on node:crypto;
// the uuid package is outside this run's approved list (DECISIONS-PENDING).
import { randomBytes, createHash } from 'node:crypto';

/** @param {number} [nowMs] @returns {string} */
export function uuidv7(nowMs = Date.now()) {
  const bytes = randomBytes(16);
  let ts = BigInt(nowMs);
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = Number(ts & 0xffn);
    ts >>= 8n;
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** @param {unknown} v @returns {v is string} */
export function isUuid(v) {
  return typeof v === 'string' && UUID.test(v);
}

/** A 256-bit random token, base64url. */
export function randomToken() {
  return randomBytes(32).toString('base64url');
}

/** @param {string} token @returns {Buffer} SHA-256 of the token; raw tokens are never stored (NFR-SEC-03). */
export function sha256(token) {
  return createHash('sha256').update(token).digest();
}
