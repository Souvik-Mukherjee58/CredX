// The PostgreSQL client of knex with one addition: a transaction may name its tenant, and then BEGIN and the tenant go
// out in one message. Every tenant request opens such a transaction, and sending a statement and reading its answer was
// the largest part of an API process's CPU time (docs/operations/capacity.md).
import knex from 'knex';
import pg from 'pg';
import { isUuid } from './ids.js';

/** @typedef {import('knex').Knex.TransactionConfig & { orgId?: string }} TenantConfig */
/**
 * What opening a transaction uses of knex's own class, which its types leave out.
 * @typedef {{ begin: (connection: unknown) => Promise<unknown>,
 *   rollback: (connection: unknown, err: unknown) => Promise<unknown>,
 *   trxClient: { query: (connection: unknown, sql: string) => Promise<unknown> } }} OpeningTransaction
 */

/** @param {object} trx @returns {trx is OpeningTransaction} */
const canOpen = (trx) => 'begin' in trx && 'rollback' in trx && 'trxClient' in trx;

/** SET LOCAL ends with the transaction, like set_config(…, true). @param {string} orgId */
function beginFor(orgId) {
  // This text is not a prepared statement and cannot take a parameter.
  if (!isUuid(orgId)) throw new Error('A tenant transaction needs the id of an organization.');
  return `BEGIN; SET LOCAL app.org_id = ${pg.escapeLiteral(orgId)}`;
}

/** knex's own PostgreSQL client; creating it opens no connection. @type {typeof import('knex').Knex.Client} */
const PostgresClient = knex({ client: 'pg' }).client.constructor;

export class TenantClient extends PostgresClient {
  /** @param {unknown} container @param {TenantConfig} config @param {unknown} outer the transaction around this one */
  transaction(container, config, outer) {
    const orgId = config?.orgId;
    if (orgId === undefined) return super.transaction(container, config, outer);
    // A savepoint would set nothing, and the tenant would silently stay the outer one.
    if (outer) throw new Error('A tenant transaction cannot be opened inside another one.');
    const begin = beginFor(orgId);
    const opening = super.transaction(container, config, outer);
    // An update of knex that opens transactions in another way must fail here, never run without a tenant.
    if (!canOpen(opening)) throw new Error('This version of knex opens transactions in another way.');
    opening.begin = async (connection) => {
      try {
        return await opening.trxClient.query(connection, begin);
      } catch (err) {
        // BEGIN may have worked: the connection must not go back to the pool inside a transaction.
        await opening.rollback(connection, err);
        throw err; // so that the work of the transaction never starts
      }
    };
    return opening;
  }
}
