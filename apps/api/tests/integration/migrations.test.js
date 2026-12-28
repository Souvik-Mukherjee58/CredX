// Migrations on a scratch database of their own, never credx_test:
// - a database created at main (its three migrations), holding rows written in main's schema, upgrades to the newest
//   schema with every row kept, the new columns backfilled, row-level security in force, and the app working on the
//   old rows (login, list, decrypt, assess);
// - rollback undoes the latest batch only; rollback-all refuses without --yes and always under NODE_ENV=production.
// The scratch database is created and dropped through the local superuser of the compose stack (development only).
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import { migrate, MigrateRefusedError } from '../../scripts/migrate.js';
import { createTestApp, bearer, PASSWORD } from '../helpers/harness.js';
import { hashPassword } from '../../src/platform/passwords.js';
import { seal } from '../../src/platform/crypto.js';
import { createDb, inOrgTx } from '../../src/platform/db.js';
import { SCORE } from '../helpers/underwriting.js';

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIGRATIONS = path.join(API, 'migrations');
/** The migrations on main (daa1816): the schema a deployed database has before this branch. */
const MAIN = [
  '20261211000001_identity_and_audit.js',
  '20261211000002_lending_core.js',
  '20261215000001_reliability_and_scoring.js',
];
const SUPERUSER =
  process.env.TEST_SUPERUSER_DATABASE_URL ??
  'postgres://postgres:postgres_local_only@localhost:5432/postgres';
const NAME = `credx_upgrade_${randomBytes(4).toString('hex')}`;
/** @param {string} user @param {string} password */
const urlAs = (user, password) => {
  const u = new URL(SUPERUSER);
  u.username = user;
  u.password = password;
  u.pathname = `/${NAME}`;
  return u.toString();
};
const MIGRATOR = urlAs('credx_migrator', 'migrator_local_only');
const APP = urlAs('credx_app', 'app_local_only');

/** @param {string} url @param {string} [scope] */
const connect = (url, scope) =>
  knex({
    client: 'pg',
    connection: url,
    pool: {
      min: 0,
      max: 2,
      afterCreate: (
        /** @type {import('pg').Client} */ conn,
        /** @type {(e: Error | null, c: unknown) => void} */ done,
      ) =>
        scope ? conn.query(`SET app.scope = '${scope}'`, (err) => done(err ?? null, conn)) : done(null, conn),
    },
  });

/** Applies main's migrations only, as one batch, like a database deployed from main. */
async function migrateToMain() {
  const db = connect(MIGRATOR);
  try {
    await db.migrate.latest({
      migrationSource: {
        getMigrations: async () => MAIN,
        getMigrationName: (/** @type {string} */ m) => m,
        getMigration: (/** @type {string} */ m) => import(`file://${path.join(MIGRATIONS, m)}`),
      },
    });
  } finally {
    await db.destroy();
  }
}

/** @param {import('knex').Knex} db */
const tables = async (db) =>
  (await db.raw("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).rows.map(
    (/** @type {{ tablename: string }} */ r) => r.tablename,
  );

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
const ORG = randomUUID();
const OTHER = randomUUID();
const USER = randomUUID();
const BORROWER = randomUUID();
const PRODUCT = randomUUID();
const SUBMITTED = randomUUID();
const DRAFT = randomUUID();
const EMAIL = `upgrade-${randomBytes(3).toString('hex')}@example.com`;
const PAN = 'ABCDE1234F';

/** Rows written in main's schema, as the owner (main had no row-level security). @param {import('knex').Knex} db */
async function seedAtMain(db) {
  const dek = t.stores.keyRing.newTenantKey();
  for (const [id, slug] of [
    [ORG, `upgrade-${randomBytes(3).toString('hex')}`],
    [OTHER, `other-${randomBytes(3).toString('hex')}`],
  ]) {
    await db('organizations').insert({
      id,
      name: 'Upgrade Finance',
      slug,
      dek_wrapped: dek.wrapped,
      dek_key_id: dek.keyId,
    });
    await db('audit_chain_heads').insert({ chain_key: id, organization_id: id });
  }
  await db('users').insert({
    id: USER,
    email: EMAIL,
    full_name: 'Old Owner',
    password_hash: await hashPassword(PASSWORD, 4),
  });
  const owner = await db('roles').whereNull('organization_id').where({ name: 'ORG_OWNER' }).first('id');
  await db('memberships').insert({
    organization_id: ORG,
    id: randomUUID(),
    user_id: USER,
    role_id: owner.id,
  });
  await db('borrowers').insert({
    organization_id: ORG,
    id: BORROWER,
    full_name: 'Asha Example',
    full_name_normalized: 'asha example',
    date_of_birth: '1990-01-01',
    pan_enc: seal(Buffer.from(PAN), dek.dek, dek.keyId),
    pan_bidx: t.stores.keyRing.blindIndex(ORG, PAN),
    pan_last4: '234F',
    enc_key_id: dek.keyId,
    employment_type: 'SALARIED',
    declared_monthly_income_minor: '7500000',
    currency: 'INR',
    created_by: USER,
  });
  await db('loan_products').insert({
    organization_id: ORG,
    id: PRODUCT,
    code: 'PL-OLD',
    name: 'Personal loan',
    currency: 'INR',
    min_amount_minor: '1000000',
    max_amount_minor: '100000000',
    min_tenure_months: 6,
    max_tenure_months: 60,
    min_annual_rate: '0.100000',
    max_annual_rate: '0.240000',
    eligible_borrower_types: ['INDIVIDUAL'],
    created_by: USER,
  });
  const app = {
    organization_id: ORG,
    borrower_id: BORROWER,
    product_id: PRODUCT,
    currency: 'INR',
    tenure_months: 36,
    created_by: USER,
  };
  await db('loan_applications').insert([
    {
      ...app,
      id: SUBMITTED,
      reference_no: 'APP-OLD-0001',
      amount_minor: '50000000',
      purpose: 'Old submitted',
      status: 'SUBMITTED',
      submitted_at: new Date(),
      version: 2,
    },
    { ...app, id: DRAFT, reference_no: 'APP-OLD-0002', amount_minor: '20000000', purpose: 'Old draft' },
  ]);
  await db('application_state_history').insert({
    organization_id: ORG,
    id: randomUUID(),
    application_id: SUBMITTED,
    from_status: 'DRAFT',
    to_status: 'SUBMITTED',
    action: 'submit',
    actor_type: 'USER',
    actor_id: USER,
    application_version: 2,
  });
  await db('credit_scores').insert({
    organization_id: ORG,
    id: randomUUID(),
    application_id: SUBMITTED,
    recommendation: 'REFER',
    flags: ['POLICY_ONLY'],
    latency_ms: 2,
    created_by: USER,
    shadow: JSON.stringify({ version: 'pd-shadow-1', bins: [1, 2] }),
  });
  await db('outbox_events').insert({
    id: randomUUID(),
    organization_id: ORG,
    aggregate_type: 'loan_application',
    aggregate_id: SUBMITTED,
    event_type: 'loan_application.submitted',
    topic: 'credx.loan-applications.v1',
    payload: JSON.stringify({ applicationId: SUBMITTED }),
  });
}

beforeAll(async () => {
  const su = knex({ client: 'pg', connection: SUPERUSER, pool: { min: 0, max: 1 } });
  try {
    await su.raw(`CREATE DATABASE ${NAME} OWNER credx_migrator`);
  } finally {
    await su.destroy();
  }
  const local = knex({
    client: 'pg',
    connection: urlAs(new URL(SUPERUSER).username, decodeURIComponent(new URL(SUPERUSER).password)),
    pool: { min: 0, max: 1 },
  });
  try {
    await local.raw('CREATE EXTENSION IF NOT EXISTS citext; GRANT USAGE ON SCHEMA public TO credx_app');
  } finally {
    await local.destroy();
  }
  t = await createTestApp({ DATABASE_URL: APP, MIGRATION_DATABASE_URL: MIGRATOR });
}, 60_000);

afterAll(async () => {
  await t?.close();
  const su = knex({ client: 'pg', connection: SUPERUSER, pool: { min: 0, max: 1 } });
  try {
    await su.raw(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ? AND pid <> pg_backend_pid()',
      [NAME],
    );
    await su.raw(`DROP DATABASE IF EXISTS ${NAME}`);
  } finally {
    await su.destroy();
  }
});

describe('upgrading a database created at main, with rows, to the newest schema', () => {
  /** @type {Record<string, number>} */
  const before = {};
  const COUNTED = [
    'organizations',
    'users',
    'memberships',
    'borrowers',
    'loan_products',
    'loan_applications',
    'application_state_history',
    'credit_scores',
    'outbox_events',
  ];

  it('applies main, then every later migration as one batch, keeping every row', async () => {
    await migrateToMain();
    const owner = connect(MIGRATOR);
    try {
      await seedAtMain(owner);
      for (const table of COUNTED) before[table] = Number((await owner(table).count('* as n'))[0].n);
    } finally {
      await owner.destroy();
    }
    const all = (await import('node:fs'))
      .readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith('.js'))
      .sort();
    const applied = await migrate(MIGRATOR);
    expect(applied).toEqual(all.filter((f) => !MAIN.includes(f)));
    const admin = connect(MIGRATOR, 'platform');
    try {
      for (const table of COUNTED)
        expect([table, Number((await admin(table).count('* as n'))[0].n)]).toEqual([table, before[table]]);
      expect(
        await admin('loan_applications').where({ id: SUBMITTED }).first('status', 'amount_minor', 'version'),
      ).toEqual({
        status: 'SUBMITTED',
        amount_minor: '50000000',
        version: 2,
      });
      expect(
        await admin('credit_scores').where({ application_id: SUBMITTED }).first('shadow_version'),
      ).toEqual({
        shadow_version: 'pd-shadow-1',
      });
      expect(await admin('loan_products').where({ id: PRODUCT }).first('maker_approval_limit_minor')).toEqual(
        {
          maker_approval_limit_minor: null,
        },
      );
      const batches = await admin('knex_migrations').distinct('batch').orderBy('batch');
      expect(batches.map((b) => b.batch)).toEqual([1, 2]);
    } finally {
      await admin.destroy();
    }
  });

  it('puts the old rows under row-level security: each tenant sees its own, a connection without one sees none', async () => {
    const app = createDb(APP, 2);
    try {
      const mine = await inOrgTx(app, ORG, (tx) => tx('loan_applications').select('id'));
      expect(mine.map((r) => r.id).sort()).toEqual([SUBMITTED, DRAFT].sort());
      expect(await inOrgTx(app, OTHER, (tx) => tx('loan_applications').select('id'))).toEqual([]);
      expect(await app('loan_applications').select('id')).toEqual([]);
    } finally {
      await app.destroy();
    }
  });

  it('serves the old rows through the app: login, list, decrypt, assess with the limit copy', async () => {
    const login = await t.api().post('/api/v1/auth/login').send({ email: EMAIL, password: PASSWORD });
    expect(login.status).toBe(200);
    const token = login.body.data.accessToken;
    const list = await t.api().get('/api/v1/loan-applications').set(bearer(token));
    expect(list.body.data.map((/** @type {{ id: string }} */ a) => a.id).sort()).toEqual(
      [SUBMITTED, DRAFT].sort(),
    );
    const borrower = await t.api().get(`/api/v1/borrowers/${BORROWER}`).set(bearer(token));
    expect(borrower.status).toBe(200);
    const assessed = await t
      .api()
      .post(`/api/v1/loan-applications/${SUBMITTED}/assessment`)
      .set(bearer(token))
      .set('If-Match', '"2"')
      .send(SCORE);
    expect(assessed.status).toBe(201);
    expect(assessed.body.data.case).toMatchObject({
      status: 'QUEUED',
      amount: { amountMinor: '50000000', currency: 'INR' },
      approvalLimit: null,
    });
  });
});

describe('rolling back', () => {
  it('rollback undoes the latest batch only: main’s tables and rows stay', async () => {
    // A reason main does not know, on a row that only the platform scope can see.
    const platform = connect(MIGRATOR, 'platform');
    const session = platform('refresh_tokens').where({ user_id: USER });
    expect(await session.update({ revoked_at: new Date(), revoked_reason: 'PASSWORD_CHANGED' })).toBe(1);
    await platform.destroy();
    const undone = await migrate(MIGRATOR, 'rollback');
    expect(undone.length).toBeGreaterThan(0);
    expect(undone.every((f) => !MAIN.includes(f))).toBe(true);
    const owner = connect(MIGRATOR);
    try {
      const left = await tables(owner);
      expect(left).toContain('loan_applications');
      expect(left).not.toContain('underwriting_cases');
      expect(Number((await owner('loan_applications').count('* as n'))[0].n)).toBe(2);
      expect(await owner('refresh_tokens').distinct('revoked_reason')).toEqual([
        { revoked_reason: 'LOGOUT_ALL' },
      ]);
      expect((await owner('knex_migrations').select('name')).map((r) => r.name).sort()).toEqual(
        [...MAIN].sort(),
      );
    } finally {
      await owner.destroy();
    }
    expect((await migrate(MIGRATOR)).length).toBe(undone.length);
  });

  it('rollback-all refuses without --yes, and under NODE_ENV=production even with it; nothing is undone', async () => {
    await expect(migrate(MIGRATOR, 'rollback-all')).rejects.toBeInstanceOf(MigrateRefusedError);
    await expect(migrate(MIGRATOR, 'rollback-all', { yes: true, nodeEnv: 'production' })).rejects.toThrow(
      /production/,
    );
    const run = (/** @type {string[]} */ args, /** @type {Record<string, string>} */ env = {}) =>
      spawnSync(process.execPath, ['scripts/migrate.js', ...args], {
        cwd: API,
        env: { ...process.env, NODE_ENV: 'test', MIGRATION_DATABASE_URL: MIGRATOR, ...env },
        encoding: 'utf8',
      });
    for (const [args, env] of [
      [['rollback-all'], {}],
      [['rollback-all', '--yes'], { NODE_ENV: 'production' }],
      [['drop'], {}],
      [['rollback', '--force'], {}],
    ]) {
      const res = run(/** @type {string[]} */ (args), /** @type {Record<string, string>} */ (env));
      expect([res.status, res.stderr]).toEqual([2, expect.stringMatching(/^migration refused: /)]);
    }
    const owner = connect(MIGRATOR);
    try {
      expect(await tables(owner)).toContain('underwriting_cases');
    } finally {
      await owner.destroy();
    }
    const res = run(['rollback-all', '--yes']);
    expect(res.status).toBe(0);
    const empty = connect(MIGRATOR);
    try {
      expect((await tables(empty)).filter((n) => !n.startsWith('knex_'))).toEqual([]);
    } finally {
      await empty.destroy();
    }
  });
});
