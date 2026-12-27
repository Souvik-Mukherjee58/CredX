// One Idempotency-Key for one thing to do. A write that did not succeed keeps its key: it may have been applied without its
// answer arriving, and when the person sends the same again the server then answers with what it did the first time.

/** @typedef {{ body?: unknown, ifMatch?: number }} Write */

/** @type {Map<string, string>} */
const keys = new Map();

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

/** What is sent from now on is a new thing to do: the person left the page, or the session is another one's. */
export const forgetKeys = () => keys.clear();
