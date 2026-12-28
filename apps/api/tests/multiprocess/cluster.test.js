// More than one process: three API processes and two workers, real child processes on the
// compose stores. Every rule that must hold across processes is checked through different processes: the shared rate
// limit, session refresh, idempotency, claims, event delivery (one case per application) and the audit chain order.
// Then one API and one worker are killed (SIGKILL) under load: no acknowledged write is lost, no application gets two
// cases, and every audit chain still verifies.
import { randomBytes, randomUUID } from 'node:crypto';
import { startApi, startWorker } from '../helpers/processes.js';
import { createAdminDb } from '../helpers/harness.js';
import { until } from '../helpers/waits.js';
import { createDb, inOrgTx } from '../../src/platform/db.js';
import { verifyChain } from '../../src/modules/audit/index.js';

const PASSWORD = 'correct-horse-battery-staple';
const SCORE = {
  monthlyObligations: { amountMinor: '1500000', currency: 'INR' },
  bureau: { historyMonths: 60, delinquencies24m: 0, utilization: '0.3000', inquiries6m: 1 },
};
/** The API processes trust one proxy hop, so each test can speak from its own client address (rate-limit keys). */
// The production auth limit (10 a minute per client address), not the test suite's raised one.
const ENV = { TRUST_PROXY_HOPS: '1', AUTH_RATE_LIMIT_PER_MINUTE: '10' };

/** @type {Awaited<ReturnType<typeof startApi>>[]} */
const apis = [];
/** @type {Awaited<ReturnType<typeof startWorker>>[]} */
const workers = [];
/** @type {import('knex').Knex} */
let admin;
/** @type {import('knex').Knex} */
let appDb;
/** @type {{ token: string, orgId: string }} */
let o;
/** A client address of its own, random per run, so no earlier run's budget (same minute) is shared. */
const freshIp = () => {
  const [a, b, c] = randomBytes(3);
  return `10.${a}.${b}.${c}`;
};

/**
 * One HTTP call to API process `i` (modulo the live ones given).
 * @param {number} i @param {string} method @param {string} path
 * @param {{ token?: string, body?: unknown, headers?: Record<string, string>, ip?: string, among?: typeof apis }} [opts]
 */
async function call(i, method, path, opts = {}) {
  const among = opts.among ?? apis;
  const headers = {
    'content-type': 'application/json',
    'user-agent': 'multiprocess-test',
    ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    ...(opts.ip ? { 'x-forwarded-for': opts.ip } : {}),
    ...opts.headers,
  };
  const res = await fetch(`${among[i % among.length].url}/api/v1${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

let panSeq = Math.floor(Math.random() * 9000);
const pan = () => {
  panSeq += 1;
  const l = (/** @type {number} */ n) => String.fromCharCode(65 + (Math.floor(n) % 26));
  return `MP${l(panSeq / 676)}${l(panSeq / 26)}${l(panSeq)}${String(panSeq % 10_000).padStart(4, '0')}Z`;
};

/** A product and a borrower of the organization. @param {number} i */
async function seed(i) {
  const product = await call(i, 'POST', '/loan-products', {
    token: o.token,
    body: {
      code: `MP-${randomUUID().slice(0, 8).toUpperCase()}`,
      name: 'Personal loan',
      minAmount: { amountMinor: '1000000', currency: 'INR' },
      maxAmount: { amountMinor: '100000000', currency: 'INR' },
      minTenureMonths: 6,
      maxTenureMonths: 60,
      minAnnualRate: '0.100000',
      maxAnnualRate: '0.240000',
      eligibleBorrowerTypes: ['INDIVIDUAL'],
    },
  });
  const borrower = await call(i + 1, 'POST', '/borrowers', {
    token: o.token,
    body: {
      type: 'INDIVIDUAL',
      fullName: 'Multi Process',
      dateOfBirth: '1990-01-01',
      pan: pan(),
      employmentType: 'SALARIED',
      declaredMonthlyIncome: { amountMinor: '7500000', currency: 'INR' },
    },
  });
  expect([product.status, borrower.status]).toEqual([201, 201]);
  return { productId: product.body.data.id, borrowerId: borrower.body.data.id };
}

/** A submitted application, each step on another process. @param {number} i @param {typeof apis} [among] */
async function submitted(i, among = apis) {
  const s = await seed(i);
  const created = await call(i, 'POST', '/loan-applications', {
    token: o.token,
    among,
    body: {
      borrowerId: s.borrowerId,
      productId: s.productId,
      amount: { amountMinor: '50000000', currency: 'INR' },
      tenureMonths: 36,
      purpose: 'Multi-process test',
    },
  });
  expect(created.status).toBe(201);
  const sub = await call(i + 1, 'POST', `/loan-applications/${created.body.data.id}/actions/submit`, {
    token: o.token,
    among,
    headers: { 'if-match': '"1"' },
    body: {},
  });
  expect(sub.status).toBe(200);
  return sub.body.data;
}

beforeAll(async () => {
  admin = createAdminDb();
  appDb = createDb(process.env.DATABASE_URL ?? '', 2);
  for (let i = 0; i < 3; i += 1) apis.push(await startApi(ENV));
  for (let i = 0; i < 2; i += 1) workers.push(await startWorker());
  const tag = randomUUID().slice(0, 8);
  const reg = await call(0, 'POST', '/auth/register-organization', {
    ip: freshIp(),
    body: {
      organization: { name: `Multi Process ${tag}`, slug: `multi-${tag}` },
      owner: { fullName: 'Multi Owner', email: `multi-${tag}@example.com`, password: PASSWORD },
    },
  });
  expect(reg.status).toBe(201);
  o = {
    token: reg.body.data.accessToken,
    orgId: reg.body.data.organization.id,
    email: `multi-${tag}@example.com`,
  };
}, 120_000);

afterAll(async () => {
  for (const p of [...apis, ...workers]) p.kill('SIGTERM');
  await Promise.all([...apis, ...workers].map((p) => p.exited));
  await admin.destroy();
  await appDb.destroy();
});

describe('three API processes and two workers share one state', () => {
  it('the auth rate limit is one budget across processes, not one per process', async () => {
    // The limit counts by the minute of the clock, and these processes have no other: not across the end of one.
    await until(() => new Date().getSeconds() < 45);
    const ip = freshIp();
    const statuses = [];
    for (let i = 0; i < 15; i += 1)
      statuses.push(
        (
          await call(i, 'POST', '/auth/login', {
            ip,
            body: { email: `nobody-${randomUUID()}@example.com`, password: 'wrong-password-123' },
          })
        ).status,
      );
    expect(statuses.filter((s) => s !== 429)).toHaveLength(10); // AUTH_RATE_LIMIT_PER_MINUTE, over all three
    expect(statuses.slice(10)).toEqual([429, 429, 429, 429, 429]);
  });

  it('a session refreshes through any process, and a logout on one is final on every other', async () => {
    const ip = freshIp();
    const login = await call(0, 'POST', '/auth/login', { ip, body: { email: o.email, password: PASSWORD } });
    expect(login.status).toBe(200);
    const cookieOf = (/** @type {Headers} */ h) =>
      /credx_refresh=([^;]+)/.exec(h.get('set-cookie') ?? '')?.[1];
    let cookie = cookieOf(login.headers);
    for (const i of [1, 2, 0]) {
      const r = await call(i, 'POST', '/auth/refresh', {
        ip,
        headers: { cookie: `credx_refresh=${cookie}`, 'x-csrf': '1' },
        body: {},
      });
      expect(r.status).toBe(200);
      cookie = cookieOf(r.headers);
    }
    const out = await call(2, 'POST', '/auth/logout', {
      ip,
      token: login.body.data.accessToken,
      headers: { cookie: `credx_refresh=${cookie}`, 'x-csrf': '1' },
      body: {},
    });
    expect(out.status).toBe(204);
    for (const i of [0, 1]) {
      const r = await call(i, 'POST', '/auth/refresh', {
        ip,
        headers: { cookie: `credx_refresh=${cookie}`, 'x-csrf': '1' },
        body: {},
      });
      expect(r.status).toBe(401);
    }
  });

  it('one Idempotency-Key sent to three processes at once creates one borrower; later sends replay it', async () => {
    const key = randomUUID();
    const body = {
      type: 'INDIVIDUAL',
      fullName: 'Idem Potent',
      dateOfBirth: '1990-01-01',
      pan: pan(),
      employmentType: 'SALARIED',
      declaredMonthlyIncome: { amountMinor: '7500000', currency: 'INR' },
    };
    const send = (/** @type {number} */ i) =>
      call(i, 'POST', '/borrowers', { token: o.token, headers: { 'idempotency-key': key }, body });
    const together = await Promise.all([send(0), send(1), send(2)]);
    expect(together.every((r) => [201, 409].includes(r.status))).toBe(true);
    expect(together.filter((r) => r.status === 201).length).toBeGreaterThanOrEqual(1);
    const ids = new Set();
    for (const i of [0, 1, 2]) {
      const r = await send(i);
      expect(r.status).toBe(201);
      ids.add(r.body.data.id);
    }
    expect(ids.size).toBe(1);
    const rows = await admin('borrowers').where({ organization_id: o.orgId, id: [...ids][0] });
    expect(rows).toHaveLength(1);
  });

  it('three processes claiming one case at once: exactly one wins', async () => {
    const app = await submitted(0);
    const assessed = await call(1, 'POST', `/loan-applications/${app.id}/assessment`, {
      token: o.token,
      headers: { 'if-match': `"${app.version}"` },
      body: SCORE,
    });
    expect(assessed.status).toBe(201);
    const kase = assessed.body.data.case;
    const claims = await Promise.all(
      [0, 1, 2].map((i) =>
        call(i, 'POST', `/underwriting/cases/${kase.id}/claim`, {
          token: o.token,
          headers: { 'if-match': `"${kase.version}"` },
          body: {},
        }),
      ),
    );
    expect(claims.map((r) => r.status).sort()).toEqual([200, 409, 409]);
  });

  it('two workers open exactly one case for each application submitted through any process', async () => {
    const apps = [];
    for (let i = 0; i < 9; i += 1) apps.push(await submitted(i));
    const ids = apps.map((a) => a.id);
    await until(
      async () => (await admin('underwriting_cases').whereIn('application_id', ids)).length === ids.length,
    );
    // One case per application is a unique constraint; what two workers could still do twice is create it twice and
    // audit both: each case has exactly one creation event.
    const cases = await admin('underwriting_cases').whereIn('application_id', ids).select('id');
    const created = await admin('audit_events')
      .whereIn(
        'entity_id',
        cases.map((c) => c.id),
      )
      .where({ action: 'underwriting_case.created' })
      .groupBy('entity_id')
      .count('* as n');
    expect(created.map((r) => Number(r.n))).toEqual(cases.map(() => 1));
  }, 120_000);

  it('the audit chain written by three processes verifies, in sequence order without gaps', async () => {
    const result = await inOrgTx(appDb, o.orgId, (tx) => verifyChain(tx, o.orgId));
    expect(result.valid).toBe(true);
    expect(result.checked).toBeGreaterThan(20);
    const seqs = (
      await admin('audit_events').where({ organization_id: o.orgId }).orderBy('seq').select('seq')
    ).map((r) => Number(r.seq));
    expect(seqs).toEqual(seqs.map((_s, i) => i + 1));
  });
});

describe('one API and one worker killed under load', () => {
  it('loses no acknowledged write, opens no second case, and leaves every audit chain valid', async () => {
    /** @type {string[]} */
    const acknowledged = [];
    let failed = 0;
    let stop = false;
    const killed = { api: apis[1], worker: workers[0] };
    /** One client: submits applications through the processes in turn until told to stop. @param {number} n */
    const client = async (n) => {
      for (let i = n; !stop; i += 3) {
        try {
          const app = await submitted(i);
          acknowledged.push(app.id);
        } catch {
          failed += 1; // a request to the killed process, or one cut by the kill: never acknowledged
        }
      }
    };
    const load = Promise.all(Array.from({ length: 8 }, (_v, n) => client(n)));
    await until(() => acknowledged.length >= 10);
    killed.api.kill('SIGKILL');
    killed.worker.kill('SIGKILL');
    await Promise.all([killed.api.exited, killed.worker.exited]);
    const atKill = acknowledged.length;
    apis.splice(1, 1);
    workers.splice(0, 1);
    await until(() => acknowledged.length >= atKill + 15);
    stop = true;
    await load;
    // No lost write: every acknowledged submission is in PostgreSQL, submitted.
    const rows = await admin('loan_applications').whereIn('id', acknowledged).select('id', 'status');
    expect(rows).toHaveLength(acknowledged.length);
    expect(rows.filter((r) => r.status !== 'SUBMITTED')).toEqual([]);
    // The surviving worker reclaims what the killed one held (after the consumer's idle time) and finishes the rest.
    await until(
      async () =>
        (await admin('underwriting_cases').whereIn('application_id', acknowledged)).length ===
        acknowledged.length,
    );
    // No case created twice: each has exactly one creation event (the unique constraint stops a second row).
    const cases = await admin('underwriting_cases').whereIn('application_id', acknowledged).select('id');
    const created = await admin('audit_events')
      .whereIn(
        'entity_id',
        cases.map((c) => c.id),
      )
      .where({ action: 'underwriting_case.created' })
      .groupBy('entity_id')
      .count('* as n');
    expect(created.map((r) => Number(r.n))).toEqual(cases.map(() => 1));
    const result = await inOrgTx(appDb, o.orgId, (tx) => verifyChain(tx, o.orgId));
    expect(result.valid).toBe(true);
    process.stdout
      .write(`multiprocess kill: ${acknowledged.length} acknowledged, ${failed} failed during the kill
`);
  }, 240_000);
});
