// One Idempotency-Key for one thing to do. A write that did not succeed keeps its key: it may have been applied without its
// answer arriving, and when the person sends the same again the server then answers with what it did the first time.

/** @type {Map<string, string>} */
const pending = new Map();

/** The same write: route, body and record version. @param {string} path @param {{ body?: unknown, ifMatch?: number }} write */
const writeOf = (path, { body, ifMatch }) => JSON.stringify([path, ifMatch, body]);

/** @param {string} path @param {{ body?: unknown, ifMatch?: number }} write */
export function keyOf(path, write) {
  const id = writeOf(path, write);
  const key = pending.get(id) ?? crypto.randomUUID();
  pending.set(id, key);
  return key;
}

/** It succeeded: the same write again is a new one. @param {string} path @param {{ body?: unknown, ifMatch?: number }} write */
export const answered = (path, write) => pending.delete(writeOf(path, write));

/** The session ended: the next person's writes are their own. */
export const forgetKeys = () => pending.clear();
