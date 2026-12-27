// Multi-tenancy layer 3: row-level security on every tenant table, keyed on app.org_id.
// - Every table with an organization_id column (and organizations itself) has RLS enabled AND forced, with a policy on
//   app_current_org(); a new tenant table without one fails here.
// - The application role owns nothing and cannot bypass RLS; platform-wide work goes through a reviewed list of
//   SECURITY DEFINER functions.
// - A query with no organization filter reads and writes only the current tenant's rows; with no tenant, none.
import { randomUUID } from 'node:crypto';
import { createTestApp, registerOrg, seedLending, unique } from '../helpers/harness.js';
import { inOrgTx, setTenant, createDb } from '../../src/platform/db.js';

const ROLLBACK = new Error('rollback');
/**
 * Runs `fn` as the application role, as tenant `orgId` (or with no tenant), and always rolls back, so a missing policy
 * can never damage other rows. @template T @param {string | null} orgId
 * @param {(tx: import('knex').Knex.Transaction) => Promise<T>} fn @returns {Promise<T>}
 */
async function rolledBack(orgId, fn) {
  /** @type {T | undefined} */
  let out;
  await t.stores.db
    .transaction(async (tx) => {
      if (orgId) await setTenant(tx, orgId);
      out = await fn(tx);
      throw ROLLBACK;
    })
    .catch((err) => {
      if (err !== ROLLBACK) throw err;
    });
  return /** @type {T} */ (out);
}

/**
 * The reviewed platform functions the application role may execute, and why (multi-tenancy.md, RLS section). The relay
 * and retention functions belong to the worker role (tests/security/database-roles.test.js).
 */
const PLATFORM_FUNCTIONS = [
  'credx_invitation_tenant', // invitation acceptance presents only the token hash
  'credx_login_memberships', // login lists the active tenants of a user
  'credx_organization_ids', // the audit verification script walks every tenant's chain
  'credx_orgs_with_other_key', // master-key rotation spans tenants
  'credx_oldest_unclaimed_case', // metrics: age of the oldest unclaimed case, a timestamp only
  'credx_outbox_dead_letters_waiting', // metrics: how many dead letters wait, one number
  'credx_outbox_stats', // metrics: outbox depth and lag, no tenant in the labels
  'credx_recent_score_bins', // metrics: aggregate drift over every tenant
  'credx_refresh_token_tenant', // refresh presents only the token hash
  'credx_revoke_other_sessions', // a password change ends the user's other sessions in every tenant
  'credx_revoke_user_sessions', // logout-all revokes the user's sessions in every tenant
  'credx_live_session', // every request: the token's own session, membership and permissions, one round trip
  'credx_session_access', // the same for API processes of the earlier release, during a rollout
].sort();

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {{ orgId: string, token: string }} */
let a;
/** @type {{ orgId: string, token: string }} */
let b;

beforeAll(async () => {
  t = await createTestApp();
  a = await registerOrg(t.api());
  b = await registerOrg(t.api());
  await seedLending(t.api(), a.token, 'RLSAA1234F');
  await seedLending(t.api(), b.token, 'RLSBB1234F');
});
afterAll(() => t.close());

/** Tables with a tenant column, plus organizations (keyed by id). */
async function tenantTables() {
  const { rows } = await t.admin.raw(
    `SELECT DISTINCT c.table_name FROM information_schema.columns c
     JOIN information_schema.tables tb ON tb.table_name = c.table_name AND tb.table_schema = c.table_schema
     WHERE c.table_schema = 'public' AND tb.table_type = 'BASE TABLE' AND c.column_name = 'organization_id'
     ORDER BY 1`,
  );
  return ['organizations', ...rows.map((/** @type {{ table_name: string }} */ r) => r.table_name)];
}

describe('RLS coverage', () => {
  it('every tenant table has RLS enabled and forced, and a policy on app_current_org()', async () => {
    const tables = await tenantTables();
    expect(tables.length).toBeGreaterThanOrEqual(17);
    const { rows } = await t.admin.raw(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
              coalesce(bool_or(p.qual LIKE '%app_current_org()%' AND p.with_check LIKE '%app_current_org()%'), false) AS policy
       FROM pg_class c LEFT JOIN pg_policies p ON p.tablename = c.relname AND p.schemaname = 'public'
       WHERE c.relname = ANY(?) AND c.relnamespace = 'public'::regnamespace
       GROUP BY c.relname, c.relrowsecurity, c.relforcerowsecurity ORDER BY 1`,
      [tables],
    );
    const missing = rows.filter(
      (/** @type {{ relrowsecurity: boolean, relforcerowsecurity: boolean, policy: boolean }} */ r) =>
        !r.relrowsecurity || !r.relforcerowsecurity || !r.policy,
    );
    expect(missing).toEqual([]);
    expect(rows.length).toBe(tables.length);
  });

  it('the application role owns no table or function and cannot bypass RLS', async () => {
    const role = await t.admin.raw(
      "SELECT rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = 'credx_app'",
    );
    expect(role.rows).toEqual([{ rolsuper: false, rolbypassrls: false, rolcreaterole: false }]);
    const owned = await t.admin.raw(
      `SELECT relname FROM pg_class WHERE relowner = 'credx_app'::regrole
       UNION ALL SELECT proname FROM pg_proc WHERE proowner = 'credx_app'::regrole`,
    );
    expect(owned.rows).toEqual([]);
  });

  it('the app role may execute exactly the reviewed platform functions; each is SECURITY DEFINER with a fixed path', async () => {
    const { rows } = await t.admin.raw(
      `SELECT p.proname, p.proconfig, p.prosrc FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
         AND has_function_privilege('credx_app', p.oid, 'EXECUTE')
       ORDER BY 1`,
    );
    expect(rows.map((/** @type {{ proname: string }} */ r) => r.proname)).toEqual(PLATFORM_FUNCTIONS);
    for (const r of rows) {
      // A fixed search path, and the platform scope opened on entry and closed before the function returns.
      const opens = r.prosrc.indexOf("set_config('app.scope', 'platform', true)");
      const closes = r.prosrc.lastIndexOf("set_config('app.scope', '', true)");
      expect({ fn: r.proname, config: r.proconfig, scoped: opens > -1 && closes > opens }).toEqual({
        fn: r.proname,
        config: ['search_path=public, pg_temp'],
        scoped: true,
      });
    }
  });

  it('the idempotency lookup reads with the rights of its caller and leaves no tenant on the connection', async () => {
    const { rows } = await t.admin.raw(
      "SELECT prosecdef FROM pg_proc WHERE proname = 'credx_idempotency_record'",
    );
    expect(rows).toEqual([{ prosecdef: false }]);
    const conn = await t.stores.db.client.acquireConnection();
    try {
      await conn.query('SELECT * FROM credx_idempotency_record($1, $2, now())', [a.orgId, 'no-such-key']);
      const left = await conn.query("SELECT current_setting('app.org_id', true) AS org");
      expect(left.rows[0].org ?? '').toBe('');
    } finally {
      await t.stores.db.client.releaseConnection(conn);
    }
  });

  it('after a platform function returns, the caller has no platform scope', async () => {
    const scope = await t.stores.db.transaction(async (tx) => {
      await tx.raw('SELECT * FROM credx_outbox_stats()');
      return (await tx.raw("SELECT current_setting('app.scope', true) AS s")).rows[0].s;
    });
    expect(scope ?? '').toBe('');
  });
});

describe('role_permissions belongs to its role', () => {
  it('is forced like the tenant tables; a tenant sees the system roles and its own, never another tenant role', async () => {
    const flags = await t.admin.raw(
      "SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'role_permissions'",
    );
    expect(flags.rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
    const roleId = randomUUID();
    await t
      .admin('roles')
      .insert({ id: roleId, organization_id: b.orgId, name: `CUSTOM_${unique().toUpperCase()}` });
    await t.admin('role_permissions').insert({ role_id: roleId, permission: 'borrowers:read' });
    const seen = await inOrgTx(t.stores.db, a.orgId, (tx) =>
      tx('role_permissions').where({ role_id: roleId }),
    );
    expect(seen).toEqual([]);
    const own = await inOrgTx(t.stores.db, b.orgId, (tx) =>
      tx('role_permissions').where({ role_id: roleId }),
    );
    expect(own).toHaveLength(1);
    const system = await inOrgTx(t.stores.db, a.orgId, (tx) =>
      tx('role_permissions').count({ n: '*' }).first(),
    );
    expect(Number(system?.n)).toBeGreaterThan(0);
  });
});

describe('RLS enforcement for the application role', () => {
  it('with no tenant set, no tenant row of any table is visible', async () => {
    const tables = await tenantTables();
    await t.stores.db.transaction(async (tx) => {
      for (const table of tables) {
        const col = table === 'organizations' ? 'id' : 'organization_id';
        const row = await tx(table).whereNotNull(col).count({ n: '*' }).first();
        expect({ table, n: row?.n }).toEqual({ table, n: '0' });
      }
    });
  });

  it('a query with no organization filter reads only the current tenant, on every table', async () => {
    const tables = await tenantTables();
    await inOrgTx(t.stores.db, a.orgId, async (tx) => {
      for (const table of tables) {
        const col = table === 'organizations' ? 'id' : 'organization_id';
        const foreign = await tx(table).whereNot(col, a.orgId).whereNotNull(col).count({ n: '*' }).first();
        expect({ table, foreign: foreign?.n }).toEqual({ table, foreign: '0' });
      }
      expect((await tx('borrowers').count({ n: '*' }).first())?.n).not.toBe('0');
    });
  });

  it('an unfiltered UPDATE and DELETE touch only the current tenant; the other tenant is unchanged', async () => {
    const result = await rolledBack(a.orgId, async (tx) => ({
      changed: await tx('borrowers').update({ full_name: `Renamed ${unique()}` }),
      mine: Number((await tx('borrowers').where({ organization_id: a.orgId }).count({ n: '*' }).first())?.n),
      deleted: await tx('idempotency_keys').where('organization_id', b.orgId).delete(),
    }));
    expect(result.changed).toBe(result.mine);
    expect(result.mine).toBeGreaterThan(0);
    expect(result.deleted).toBe(0);
  });

  it('inserting or moving a row into another tenant is refused by the policy check', async () => {
    const insert = rolledBack(a.orgId, (tx) =>
      tx('idempotency_keys').insert({
        organization_id: b.orgId,
        key: `rls-${unique()}`,
        request_hash: Buffer.alloc(32),
        response_status: 200,
        response_body: null,
        expires_at: new Date(Date.now() + 60_000),
      }),
    );
    await expect(insert).rejects.toMatchObject({ code: '42501' });
    const move = rolledBack(a.orgId, (tx) => tx('loan_products').update({ organization_id: b.orgId }));
    await expect(move).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|23503)$/) });
  });

  it('a single pooled connection used by tenant A, then by B, then with no tenant, leaks nothing', async () => {
    const one = createDb(/** @type {string} */ (process.env.DATABASE_URL), 1);
    try {
      const seen = async (/** @type {string | null} */ orgId) =>
        (
          await one.transaction(async (tx) => {
            if (orgId) await setTenant(tx, orgId);
            return tx('borrowers').distinct('organization_id').pluck('organization_id');
          })
        ).sort();
      expect(await seen(a.orgId)).toEqual([a.orgId]);
      expect(await seen(b.orgId)).toEqual([b.orgId]);
      expect(await seen(null)).toEqual([]);
    } finally {
      await one.destroy();
    }
  });

  it('with no tenant set, an unfiltered UPDATE or DELETE changes nothing', async () => {
    const counts = await rolledBack(null, async (tx) => [
      await tx('borrowers').update({ full_name: 'Nobody' }),
      await tx('idempotency_keys').delete(),
    ]);
    expect(counts).toEqual([0, 0]);
  });
});
