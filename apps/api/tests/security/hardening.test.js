// NFR-SEC-11 log redaction, FR-IAM-04 rate-limit order, NFR-AUD-02 append-only, NFR-FIN-07 atomic writes.
import knex from 'knex';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  refreshCookie,
  PASSWORD,
  PAN,
  PHONE,
  unique,
} from '../helpers/harness.js';

describe('NFR-SEC-11 log redaction', () => {
  it('NFR-SEC-11 the borrower journey never logs PAN, phone, name, date of birth, password or tokens', async () => {
    const t = await createTestApp();
    try {
      const org = await registerOrg(t.api());
      const login = await t.api().post('/api/v1/auth/login').send({ email: org.email, password: PASSWORD });
      const token = login.body.data.accessToken;
      await seedLending(t.api(), token);
      await t.api().post('/api/v1/borrowers/search').set(bearer(token)).send({ pan: PAN });
      await t.api().post('/api/v1/borrowers/search').set(bearer(token)).send({ phone: PHONE });
      await t.api().get('/api/v1/borrowers?q=asha').set(bearer(token));
      const refreshed = await t
        .api()
        .post('/api/v1/auth/refresh')
        .set('Cookie', `credx_refresh=${refreshCookie(login)}`)
        .set('X-CSRF', '1');
      await t
        .api()
        .post('/api/v1/auth/logout')
        .set(bearer(token))
        .set('Cookie', `credx_refresh=${refreshCookie(refreshed)}`)
        .set('X-CSRF', '1');
      const out = t.logs.join('\n');
      expect(t.logs.length).toBeGreaterThan(5);
      for (const secret of [
        PAN,
        PHONE,
        PHONE.slice(-10),
        'Asha Example',
        'asha',
        '1990-01-01',
        PASSWORD,
        token,
        refreshCookie(login),
        refreshed.body.data.accessToken,
      ]) {
        expect(out.includes(String(secret))).toBe(false);
      }
      for (const line of t.logs) expect(JSON.parse(line).requestId).toMatch(/^[0-9a-f-]{36}$/);
    } finally {
      await t.close();
    }
  });
});

// A pinned clock keeps all requests in one fixed one-minute window (tests never depend on wall-clock timing).
const FIXED = new Date('2030-01-01T00:00:30Z');

describe('FR-IAM-04 rate-limit order (SC-28, T-29)', () => {
  it('FR-IAM-04 the 11th login per minute from one IP returns 429 before any password check', async () => {
    const t = await createTestApp(
      { AUTH_RATE_LIMIT_PER_MINUTE: '10', TRUST_PROXY_HOPS: '1' },
      { now: () => FIXED },
    );
    try {
      const ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
      const email = `rl-${unique()}@example.com`;
      for (let i = 0; i < 10; i += 1) {
        const r = await t
          .api()
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email, password: 'x' });
        expect(r.status).toBe(401);
      }
      const limited = await t
        .api()
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email, password: 'x' });
      expect(limited.status).toBe(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      const failures = await t.stores
        .db('audit_events')
        .whereNull('organization_id')
        .where({ action: 'user.login_failed', ip })
        .count({ n: '*' })
        .first();
      expect(failures).toEqual({ n: '10' });
    } finally {
      await t.close();
    }
  });

  it('FR-IAM-04 the authenticated limit is keyed by user id even when the IP changes', async () => {
    const t = await createTestApp(
      { USER_RATE_LIMIT_PER_MINUTE: '3', TRUST_PROXY_HOPS: '1' },
      { now: () => FIXED },
    );
    try {
      const org = await registerOrg(t.api());
      const statuses = [];
      for (let i = 0; i < 4; i += 1) {
        statuses.push(
          (
            await t
              .api()
              .get('/api/v1/organizations/current')
              .set('X-Forwarded-For', `10.1.1.${i}`)
              .set(bearer(org.token))
          ).status,
        );
      }
      expect(statuses).toEqual([200, 200, 200, 429]);
    } finally {
      await t.close();
    }
  });
});

describe('NFR-AUD-02 append-only tables and NFR-FIN-07 atomic writes', () => {
  /** @type {Awaited<ReturnType<typeof createTestApp>>} */
  let t;
  /** @type {import('knex').Knex} */
  let migrator;
  beforeAll(async () => {
    t = await createTestApp();
    migrator = knex({
      client: 'pg',
      connection:
        process.env.TEST_MIGRATION_DATABASE_URL ??
        'postgres://credx_migrator:migrator_local_only@localhost:5432/credx_test',
    });
  });
  afterAll(async () => {
    await migrator.destroy();
    await t.close();
  });

  it('NFR-AUD-02 the app role cannot update or delete audit events or state history, and the trigger stops the owner too', async () => {
    const org = await registerOrg(t.api());
    const seed = await seedLending(t.api(), org.token);
    const app = await createApplication(t.api(), org.token, seed);
    await expect(
      t.stores.db('audit_events').where({ organization_id: org.orgId }).update({ action: 'x.y' }),
    ).rejects.toThrow(/permission denied/);
    await expect(t.stores.db('audit_events').where({ organization_id: org.orgId }).del()).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      t.stores.db('application_state_history').where({ application_id: app.id }).del(),
    ).rejects.toThrow(/permission denied/);
    await expect(
      migrator('audit_events').where({ organization_id: org.orgId }).update({ action: 'x.y' }),
    ).rejects.toThrow(/append-only/);
    await expect(
      migrator('application_state_history').where({ application_id: app.id }).del(),
    ).rejects.toThrow(/append-only/);
  });

  it('NFR-FIN-07 a failure after the business write and before commit leaves nothing behind', async () => {
    const org = await registerOrg(t.api());
    await migrator.raw(`
      CREATE OR REPLACE FUNCTION test_fail_borrower_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.action = 'borrower.created' AND NEW.organization_id = '${org.orgId}' THEN RAISE EXCEPTION 'injected'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER trg_test_fail_borrower_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION test_fail_borrower_audit();`);
    try {
      const res = await t.api().post('/api/v1/borrowers').set(bearer(org.token)).send({
        type: 'INDIVIDUAL',
        fullName: 'Fault Example',
        dateOfBirth: '1990-01-01',
        pan: PAN,
        employmentType: 'SALARIED',
      });
      expect(res.status).toBe(500);
      expect(res.body.error.message).not.toMatch(/injected|insert|audit/i);
      expect(
        await t.stores.db('borrowers').where({ organization_id: org.orgId }).count({ n: '*' }).first(),
      ).toEqual({ n: '0' });
    } finally {
      await migrator.raw(
        'DROP TRIGGER trg_test_fail_borrower_audit ON audit_events; DROP FUNCTION test_fail_borrower_audit();',
      );
    }
  });

  it('NFR-FIN-01 money columns are BIGINT and rates NUMERIC(9,6)', async () => {
    const cols = await migrator('information_schema.columns')
      .where({ table_schema: 'public' })
      .andWhere('column_name', 'like', '%_minor')
      .select('table_name', 'column_name', 'data_type');
    expect(cols.length).toBeGreaterThan(4);
    expect(cols.every((c) => c.data_type === 'bigint')).toBe(true);
    const rates = await migrator('information_schema.columns')
      .where({ table_schema: 'public' })
      .andWhere('column_name', 'like', '%_rate')
      .select('numeric_precision', 'numeric_scale');
    expect(rates.every((r) => r.numeric_precision === 9 && r.numeric_scale === 6)).toBe(true);
  });

  it('FR-APP-03 composite keys make a cross-tenant reference impossible in the database itself', async () => {
    const a = await registerOrg(t.api());
    const b = await registerOrg(t.api());
    const seedA = await seedLending(t.api(), a.token);
    const seedB = await seedLending(t.api(), b.token);
    const appB = await createApplication(t.api(), b.token, seedB);
    await expect(
      migrator('loan_applications').where({ id: appB.id }).update({ borrower_id: seedA.borrower.id }),
    ).rejects.toThrow(/fk_loan_applications_borrowers/);
  });

  it('NFR-SEC-09 errors never leak SQL or stack traces', async () => {
    const res = await t
      .api()
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at |SyntaxError|stack/);
    const big = await t
      .api()
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@example.com', password: 'x'.repeat(1_100_000) }));
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
