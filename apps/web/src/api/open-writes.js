// Writes that did not succeed: each may have been applied without its answer arriving. The person who sends the same again
// hears what the first one did, and is never told that someone else made their own change.
import { ApiError, UnansweredError } from './failures.js';

/** @typedef {{ body?: unknown, ifMatch?: number }} Write */

/** The Idempotency-Key of each. @type {Map<string, string>} */
const keys = new Map();
/** The records, each at one version, that an unanswered write may have changed. @type {Set<string>} */
const unanswered = new Set();

/** The same thing to do: route, record version and body. @param {string} path @param {Write} write */
const writeOf = (path, { body, ifMatch }) => JSON.stringify([path, ifMatch, body]);

/** @param {string} path @param {Write} write */
export function keyOf(path, write) {
  const id = writeOf(path, write);
  const key = keys.get(id) ?? crypto.randomUUID();
  keys.set(id, key);
  return key;
}

/** It succeeded: the same write again is a new one. @param {string} path @param {Write} write @param {string} key */
export function answered(path, write, key) {
  const id = writeOf(path, write);
  if (keys.get(id) === key) keys.delete(id);
}

/** What is sent from now on is a new thing to do: the person left the page. */
export const forgetKeys = () => keys.clear();

/** The next person's writes are their own. */
export function forgetWrites() {
  keys.clear();
  unanswered.clear();
}

/**
 * The failure to show. A record found changed after an unanswered write to it may hold that write, so the failure does
 * not say who changed it. @param {string} path @param {Write} write @param {unknown} err
 */
export function failureOf(path, { ifMatch }, err) {
  if (ifMatch === undefined) return err;
  const record = `${path}@${ifMatch}`;
  if (err instanceof UnansweredError) unanswered.add(record);
  if (err instanceof ApiError && err.code === 'VERSION_MISMATCH' && unanswered.has(record))
    err.code = 'CHANGED_MEANWHILE';
  return err;
}
