// Two database roles: credx_app runs the API, credx_worker runs the outbox relay, the submission
// consumer and the retention jobs. Each executes only its own reviewed platform functions and is refused the other's,
// at run time and in the catalogue; the worker holds only the table access its jobs need, under row-level security.
import { randomUUID } from 'node:crypto';
import { createTestApp, registerOrg, seedLending, createApplication, bearer } from '../helpers/harness.js';
import { createDb } from '../../src/platform/db.js';
import { createRelay } from '../../src/platform/outbox.js';
import { purgePublishedOutbox, purgeExpiredIdempotency } from '../../src/platform/retention.js';
import { up as grantWorker } from '../../migrations/20261227000004_worker_role.js';

/** Who may execute each SECURITY DEFINER function of the schema, and why. */
const REVIEWED = {
  credx_invitation_tenant: 'app', // invitation acceptance presents only the token hash
  credx_login_memberships: 'app', // login lists the active tenants of a user
  credx_organization_ids: 'app', // the audit verification script walks every tenant's chain
  credx_orgs_with_other_key: 'app', // master-key rotation spans tenants
  credx_oldest_unclaimed_case: 'app', // /metrics: age of the oldest unclaimed case, a timestamp only
  credx_outbox_dead_letters_waiting: 'app', // /metrics: how many dead letters wait, one number
  credx_outbox_stats: 'app', // /metrics: outbox depth and lag, no tenant in the labels
  credx_recent_score_bins: 'app', // /metrics: aggregate drift over every tenant
  credx_refresh_token_tenant: 'app', // refresh presents only the token hash
  credx_revoke_other_sessions: 'app', // a password change ends the user's other sessions in every tenant
  credx_revoke_user_sessions: 'app', // logout-all revokes the user's sessions in every tenant
  credx_live_session: 'app', // every request: whether the token's own session is alive, its role and permissions
  credx_session_access: 'app', // the same for API processes of the earlier release, during a rollout
  credx_outbox_claim: 'worker', // the relay claims due events of every tenant
  credx_requeue_unprocessed_events: 'worker', // recovery: published events a consumer group never processed
  credx_purge_expired_idempotency: 'worker', // retention: expired idempotency records of every tenant
  credx_purge_published_outbox: 'worker', // retention: old published outbox rows of every tenant
};

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {import('knex').Knex} */
let worker;

beforeAll(async () => {
  t = await createTestApp();
  worker = createDb(t.config.WORKER_DATABASE_URL ?? '', 2);
});
afterAll(async () => {
  await worker.destroy();
  await t.close();
});

/** Every SECURITY DEFINER function of the schema with its signature, as the owner sees the catalogue. */
async function definers() {
  const { rows } = await t.admin.raw(
    `SELECT p.proname, p.oid::regprocedure::text AS signature,
            has_function_privilege('credx_app', p.oid, 'EXECUTE') AS app,
            has_function_privilege('credx_worker', p.oid, 'EXECUTE') AS worker,
            coalesce(array_to_string(p.proacl, ','), '') AS acl
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef ORDER BY 1`,
  );
  return /** @type {{ proname: string, signature: string, app: boolean, worker: boolean, acl: string }[]} */ (
    rows
  );
}

/** A call of the function with NULL arguments: the privilege check runs before the body. @param {string} signature */
function callOf(signature) {
  const [, name, args] = /^([a-z_]+)\((.*)\)$/.exec(signature) ?? [];
  const types = args ? args.split(',').map((a) => a.trim()) : [];
  return `SELECT ${name}(${types.map((ty) => `NULL::${ty}`).join(', ')})`;
}

describe('platform functions, by role', () => {
  it('each role may execute exactly its reviewed functions, and PUBLIC none', async () => {
    const rows = await definers();
    const actual = Object.fromEntries(
      rows.map((r) => [r.proname, r.app && r.worker ? 'both' : r.app ? 'app' : r.worker ? 'worker' : 'none']),
    );
    expect(actual).toEqual(REVIEWED);
    for (const r of rows)
      expect({ fn: r.proname, publicExecute: /(^|,)=X/.test(r.acl) }).toEqual({
        fn: r.proname,
        publicExecute: false,
      });
  });

  it('the API role is refused the worker functions when it calls them', async () => {
    const rows = (await definers()).filter(
      (r) => REVIEWED[/** @type {keyof typeof REVIEWED} */ (r.proname)] === 'worker',
    );
    expect(rows).toHaveLength(4);
    for (const r of rows)
      await expect(t.stores.db.raw(callOf(r.signature))).rejects.toThrow(
        `permission denied for function ${r.proname}`,
      );
  });

  it('the worker role is refused the API functions when it calls them', async () => {
    const rows = (await definers()).filter(
      (r) => REVIEWED[/** @type {keyof typeof REVIEWED} */ (r.proname)] === 'app',
    );
    expect(rows).toHaveLength(13);
    for (const r of rows)
      await expect(worker.raw(callOf(r.signature))).rejects.toThrow(
        `permission denied for function ${r.proname}`,
      );
  });
});

describe('the worker role', () => {
  it('is an ordinary login role: no superuser, no RLS bypass, owns nothing', async () => {
    const role = await t.admin.raw(
      "SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = 'credx_worker'",
    );
    expect(role.rows).toEqual([
      { rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false },
    ]);
    const owned = await t.admin.raw(
      `SELECT relname FROM pg_class WHERE relowner = 'credx_worker'::regrole
       UNION ALL SELECT proname FROM pg_proc WHERE proowner = 'credx_worker'::regrole`,
    );
    expect(owned.rows).toEqual([]);
  });

  it.each([
    ['read users and their password hashes', 'SELECT * FROM users LIMIT 1'],
    ['read borrowers', 'SELECT * FROM borrowers LIMIT 1'],
    ['read memberships', 'SELECT * FROM memberships LIMIT 1'],
    ['change an application status', "UPDATE loan_applications SET status = 'APPROVED'"],
    ['decide a case', "UPDATE underwriting_cases SET outcome = 'APPROVED'"],
    ['write a decision', 'INSERT INTO underwriting_decisions (organization_id) VALUES (NULL)'],
    ['delete audit events', 'DELETE FROM audit_events'],
    ['read audit events', 'SELECT * FROM audit_events LIMIT 1'],
    ['write outbox events', 'INSERT INTO outbox_events (id) VALUES (NULL)'],
    ['read credit scores', 'SELECT * FROM credit_scores LIMIT 1'],
  ])('is refused: %s', async (_what, sql) => {
    await expect(worker.raw(sql)).rejects.toThrow(/permission denied/);
  });

  it('sees no tenant rows without a tenant (row-level security applies)', async () => {
    const o = await registerOrg(t.api());
    expect(o.orgId).toBeDefined();
    expect((await worker('outbox_events').count('* as n'))[0].n).toBe('0');
    expect((await worker('loan_applications').select('id')).length).toBe(0);
  });

  it('runs its jobs: the relay claims and publishes, and the retention functions run', async () => {
    const org = await registerOrg(t.api());
    const seed = await seedLending(t.api(), org.token, 'ROLES1234Z');
    const app = await createApplication(t.api(), org.token, seed);
    const sub = await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
      .set(bearer(org.token))
      .set('If-Match', '"1"')
      .send({});
    expect(sub.status).toBe(200);
    const event = await t
      .admin('outbox_events')
      .where({ aggregate_id: app.id, event_type: 'loan_application.submitted' })
      .first('id');
    /** @type {string[]} */
    const published = [];
    const relay = createRelay({
      db: worker,
      sink: { publish: async (_topic, _key, e) => void published.push(e.eventId) },
      owner: `roles-${randomUUID()}`,
    });
    while (!published.includes(event.id)) await relay.tick(); // older events may come first
    expect(published).toContain(event.id);
    const now = new Date();
    expect(await purgePublishedOutbox(worker, { now })).toMatchObject({ deleted: expect.any(Number) });
    expect(await purgeExpiredIdempotency(worker, { now })).toMatchObject({ deleted: expect.any(Number) });
  });
});

describe('the worker role migration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses to run until the role exists, so a deploy that skipped the runbook step stops before the rollout', async () => {
    vi.stubEnv('WORKER_DB_ROLE', 'credx_worker_missing');
    await expect(grantWorker(t.admin)).rejects.toThrow(
      /role credx_worker_missing is missing: create it first/,
    );
  });

  it('refuses a role that bypasses row-level security', async () => {
    vi.stubEnv('WORKER_DB_ROLE', 'postgres');
    await expect(grantWorker(t.admin)).rejects.toThrow(/must be NOSUPERUSER NOBYPASSRLS/);
  });
});
