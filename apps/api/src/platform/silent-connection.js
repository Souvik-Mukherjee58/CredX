// PostgreSQL enforces the statement limit itself, so it always answers in time. When no answer comes, the server or the
// network between is gone without a word, and the pooled connection would wait for TCP to notice, which takes many
// minutes (ADR-0022).

/** How long after the statement limit an answer may still arrive. */
const MARGIN_MS = 2_000;

/** What this uses of a pg connection, which its types leave out. @typedef {{ readyForQuery: boolean, connection: { stream: import('node:net').Socket } }} PgConnection */

/** @param {unknown} conn @returns {conn is PgConnection} */
const isPgConnection = (conn) =>
  typeof conn === 'object' && conn !== null && 'readyForQuery' in conn && 'connection' in conn;

/**
 * Closes the connection when a statement has gone without any answer for `statementMs` and a margin: the statement
 * fails as on a lost connection, and the pool opens another.
 * @param {unknown} conn @param {number} statementMs
 */
export function closeWhenSilent(conn, statementMs) {
  // An update of pg that is built in another way must fail here, never run without this limit.
  if (!isPgConnection(conn)) throw new Error('This version of pg keeps its connection in another way.');
  const { stream } = conn.connection;
  stream.setTimeout(statementMs + MARGIN_MS, () => {
    if (!conn.readyForQuery) stream.destroy();
  });
}
