// A tenant transaction opens and names its tenant in one message (src/platform/tenant-client.js). Row-level security
// rests on that name, so what matters is that it is always there, always checked, and gone when the transaction ends.
import knex from 'knex';
import { createTestApp, registerOrg } from '../helpers/harness.js';
import { createDb, inOrgTx } from '../../src/platform/db.js';
import { createOrganizationsService } from '../../src/modules/organizations/organizations.service.js';

/** @typedef {import('knex').Knex} Knex */
const TENANT = "select current_setting('app.org_id', true) as tenant, pg_backend_pid() as pid";

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {string} */
let orgId;
/** @type {Knex} one connection, so that the next query always gets the one just given back */
let db;

beforeAll(async () => {
  t = await createTestApp();
  orgId = (await registerOrg(t.api())).orgId;
  db = createDb(t.config.DATABASE_URL, 1);
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await db.destroy();
  await t.close();
});

/** @param {Knex | import('knex').Knex.Transaction} q */
const tenantOf = async (q) => (await q.raw(TENANT)).rows[0];

it('the tenant is set with BEGIN, in one message, and ends with the transaction', async () => {
  /** @type {string[]} */
  const sent = [];
  db.on('query', (/** @type {{ sql: string }} */ q) => sent.push(q.sql));
  const inside = await inOrgTx(db, orgId, tenantOf);
  db.removeAllListeners('query');
  expect(inside.tenant).toBe(orgId);
  expect(sent).toEqual([`BEGIN; SET LOCAL app.org_id = '${orgId}'`, TENANT, 'COMMIT;']);
  const after = await tenantOf(db);
  expect(after).toEqual({ tenant: '', pid: inside.pid });
});

it('the tenant also ends when the transaction rolls back', async () => {
  const failed = new Error('failed');
  await expect(inOrgTx(db, orgId, () => Promise.reject(failed))).rejects.toBe(failed);
  expect((await tenantOf(db)).tenant).toBe('');
});

it.each([["x'; DROP TABLE users; --"], [''], ["01900000-0000-7000-8000-000000000001' "]])(
  'a tenant that is not the id of an organization is refused before anything is sent: %j',
  async (tenant) => {
    const sent = vi.fn();
    db.on('query', sent);
    await expect((async () => inOrgTx(db, tenant, tenantOf))()).rejects.toThrow('id of an organization');
    db.removeAllListeners('query');
    expect(sent).not.toHaveBeenCalled();
  },
);

it('a tenant transaction inside another transaction is refused, because it would keep the outer tenant', async () => {
  await expect(db.transaction((tx) => inOrgTx(/** @type {any} */ (tx), orgId, tenantOf))).rejects.toThrow(
    'inside another one',
  );
});

it('when opening fails halfway, the connection goes back without an open transaction', async () => {
  const client = Object.getPrototypeOf(db.client);
  const send = client._query;
  const spy = vi.spyOn(client, '_query').mockImplementation(function (connection, query) {
    const broken = query.sql.startsWith('BEGIN; SET LOCAL') ? { ...query, sql: 'BEGIN; SELECT 1/0' } : query;
    return send.call(this, connection, broken);
  });
  const work = vi.fn(tenantOf);
  await expect(inOrgTx(db, orgId, work)).rejects.toThrow('division by zero');
  expect(work).not.toHaveBeenCalled();
  spy.mockRestore();
  expect((await inOrgTx(db, orgId, tenantOf)).tenant).toBe(orgId);
});

it('settings locked by a transaction that rolls back are locked again by the next one', async () => {
  const organizations = createOrganizationsService({ db, keyRing: /** @type {any} */ (null) });
  const lockedAt = () =>
    inOrgTx(db, orgId, async (tx) => (await organizations.findById(tx, orgId))?.financial_settings_locked_at);
  const failed = new Error('failed');
  const lock = (/** @type {Error | null} */ end) =>
    inOrgTx(db, orgId, async (tx) => {
      await organizations.lockFinancialSettings(tx, orgId);
      if (end) throw end;
    });
  await expect(lock(failed)).rejects.toBe(failed);
  expect(await lockedAt()).toBeNull();
  await lock(null);
  expect(await lockedAt()).toBeInstanceOf(Date);
  await lock(null);
});

it('a connection that would ignore the tenant is refused, not answered with nothing', async () => {
  const plain = knex({ client: 'pg', connection: t.config.DATABASE_URL, pool: { min: 0, max: 1 } });
  try {
    await expect(inOrgTx(plain, orgId, tenantOf)).rejects.toThrow('not opened by createDb');
  } finally {
    await plain.destroy();
  }
});
