// Password hashing and policy (NFR-SEC-03). ADR-0013: bcrypt (pre-approved for this run) replaces argon2id.
// bcrypt reads at most 72 bytes, so the password is first reduced to base64(SHA-256(password)) (44 ASCII bytes,
// no NUL), which keeps every byte of a 128-character password significant.
import bcrypt from 'bcrypt';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BREACHED = new Set(
  readFileSync(fileURLToPath(new URL('./breached-passwords.txt', import.meta.url)), 'utf8')
    .split('\n')
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l && !l.startsWith('#')),
);

/** @param {string} password */
function prehash(password) {
  return createHash('sha256').update(password, 'utf8').digest('base64');
}

/** @param {string} password @param {number} cost @returns {Promise<string>} */
export function hashPassword(password, cost) {
  return bcrypt.hash(prehash(password), cost);
}

/** @param {string} password @param {string} hash @returns {Promise<boolean>} */
export function verifyPassword(password, hash) {
  return bcrypt.compare(prehash(password), hash);
}

/** @param {string} hash @param {number} cost @returns {boolean} true when stored parameters are below current */
export function needsRehash(hash, cost) {
  return bcrypt.getRounds(hash) < cost;
}

/**
 * Policy: 12 to 128 characters, not in the bundled breached list, not equal to the email. No composition rules.
 * @param {string} password @param {string} email @returns {string | null} a reason, or null when acceptable
 */
export function passwordProblem(password, email) {
  if (password.length < 12) return 'Password must be at least 12 characters.';
  if (password.length > 128) return 'Password must be at most 128 characters.';
  if (password.toLowerCase() === email.toLowerCase()) return 'Password must not equal the email.';
  if (BREACHED.has(password.toLowerCase())) return 'Password is too common; choose another.';
  return null;
}
