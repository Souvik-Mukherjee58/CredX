// What a client and an operator are left with after a crash at the worst moment, with real API and worker processes on
// the compose stores: an API killed after its commit and before its answer, and a database that restarts under load.
// Each time: nothing lost, nothing twice, valid audit chains, nothing stuck.
import { randomUUID } from 'node:crypto';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  inr,
} from '../helpers/harness.js';
import { startApi, startWorker } from '../helpers/processes.js';
import { createTcpProxy } from '../helpers/tcp-proxy.js';
import { pause, until } from '../helpers/waits.js';
import { inOrgTx } from '../../src/platform/db.js';
import { verifyChain } from '../../src/modules/audit/index.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {Awaited<ReturnType<typeof createTcpProxy>>} */
let postgres;
/** @type {{ kill: (s?: NodeJS.Signals) => boolean, exited: Promise<unknown> }[]} */
const started = [];

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  postgres = await createTcpProxy(process.env.DATABASE_URL ?? '', 5432);
});
afterAll(async () => {
  for (const p of started) p.kill('SIGKILL');
  await Promise.all(started.map((p) => p.exited));
  await postgres.close();
  await t.close();
});

/** Remembers a process so it is ended whatever the test does. @template {typeof started[number]} P @param {P} p */
const track = (p) => {
  started.push(p);
  return p;
};

/** One keyed POST. @param {string} url @param {string} path @param {{ key: string, body: object, version?: number }} req */
const post = (url, path, { key, body, version }) =>
  fetch(`${url}/api/v1${path}`, {
    method: 'POST',
    headers: {
      ...bearer(o.token),
      'content-type': 'application/json',
      'idempotency-key': key,
      ...(version ? { 'if-match': `"${version}"` } : {}),
    },
    body: JSON.stringify(body),
  });

const chain = () => inOrgTx(t.stores.db, o.orgId, (tx) => verifyChain(tx, o.orgId));
const auditOf = (/** @type {string} */ id, /** @type {string} */ action) =>
  t.admin('audit_events').where({ entity_id: id, action });

/** @param {Awaited<ReturnType<typeof seedLending>>} seed */
const draft = (seed) => ({
  borrowerId: seed.borrower.id,
  productId: seed.product.id,
  amount: inr('50000000'),
  tenureMonths: 36,
  purpose: `Crash ${randomUUID()}`,
});

describe('an API killed after its commit and before its answer', () => {
  /** Sends the request to an API that dies once `committed` holds, then repeats it on a healthy one. @param {string} path @param {Parameters<typeof post>[2]} req @param {() => Promise<boolean>} committed */
  async function killedThenRetried(path, req, committed) {
    const doomed = track(await startApi({ DATABASE_URL: postgres.url() }));
    const healthy = track(await startApi());
    postgres.holdRepliesAfter('COMMIT;');
    const unanswered = post(doomed.url, path, req).then(
      () => 'answered',
      () => 'cut',
    );
    await until(committed);
    doomed.kill('SIGKILL');
    postgres.holdRepliesAfter(null);
    expect(await unanswered).toBe('cut');
    return post(healthy.url, path, req);
  }

  it('creating: the retry with the same key gets the application that was created, at once', async () => {
    const body = draft(await seedLending(t.api(), o.token, 'CRASH1234F'));
    const rows = () => t.admin('loan_applications').where({ purpose: body.purpose });
    const retry = await killedThenRetried(
      '/loan-applications',
      { key: randomUUID(), body },
      async () => (await rows()).length > 0,
    );
    const saved = await rows();
    expect(saved).toHaveLength(1);
    expect([retry.status, retry.headers.get('idempotent-replayed')]).toEqual([201, 'true']);
    expect((await retry.json()).data.id).toBe(saved[0].id);
    expect(await auditOf(saved[0].id, 'application.created')).toHaveLength(1);
    expect((await chain()).valid).toBe(true);
  }, 60_000);

  it('submitting: one state change, one event and one case, whatever the client repeats', async () => {
    const app = await createApplication(t.api(), o.token, await seedLending(t.api(), o.token, 'CRASH1235F'));
    const status = async () => (await t.admin('loan_applications').where({ id: app.id }).first()).status;
    const retry = await killedThenRetried(
      `/loan-applications/${app.id}/actions/submit`,
      { key: randomUUID(), body: {}, version: 1 },
      async () => (await status()) === 'SUBMITTED',
    );
    expect([retry.status, retry.headers.get('idempotent-replayed')]).toEqual([200, 'true']);
    track(await startWorker());
    const cases = () => t.admin('underwriting_cases').where({ application_id: app.id });
    await until(async () => (await cases()).length > 0);
    expect(await t.admin('outbox_events').where({ aggregate_id: app.id })).toHaveLength(1);
    expect(await auditOf(app.id, 'application.state_changed')).toHaveLength(1);
    expect(await auditOf((await cases())[0].id, 'underwriting_case.created')).toHaveLength(1);
    expect((await chain()).valid).toBe(true);
  }, 120_000);
});

describe('PostgreSQL restarting under load', () => {
  it('every client that keeps retrying ends with exactly one application and one case', async () => {
    const through = { DATABASE_URL: postgres.url(), WORKER_DATABASE_URL: workerUrl() };
    const api = track(await startApi(through));
    const worker = track(await startWorker(through));
    const seeds = [];
    for (let i = 0; i < 6; i += 1)
      seeds.push(await seedLending(t.api(), o.token, `CRASH${String(2000 + i)}F`));
    /** Failed answers seen by the clients: proof that the restarts hit requests. @type {number[]} */
    const refused = [];
    let restarts = 0;
    /** Repeats a keyed request until it is answered with a success. @param {string} path @param {Parameters<typeof post>[2]} req */
    const persist = async (path, req) => {
      for (;;) {
        const res = await post(api.url, path, req).catch(() => null);
        if (res?.ok) return (await res.json()).data;
        refused.push(res?.status ?? 0);
        await pause(50);
      }
    };
    /** @type {{ id: string, purpose: string }[]} */
    const submitted = [];
    const client = async (/** @type {typeof seeds[number]} */ seed) => {
      for (let i = 0; i < 6 || restarts < 2; i += 1) {
        const body = draft(seed);
        const app = await persist('/loan-applications', { key: randomUUID(), body });
        const path = `/loan-applications/${app.id}/actions/submit`;
        await persist(path, { key: randomUUID(), body: {}, version: 1 });
        submitted.push({ id: app.id, purpose: body.purpose });
      }
    };
    const load = Promise.all(seeds.map(client));
    for (; restarts < 2; restarts += 1) {
      const before = submitted.length;
      await until(() => submitted.length >= before + 5);
      await postgres.cut();
      await until(() => refused.length > 0);
      await pause(1000);
      await postgres.restore();
    }
    await load;
    // Never a 500: a request that met the restart is refused as unavailable, or its record is still being settled.
    expect([...new Set(refused)].filter((s) => ![0, 409, 503].includes(s))).toEqual([]);
    const ids = submitted.map((s) => s.id);
    const rows = await t.admin('loan_applications').whereIn(
      'purpose',
      submitted.map((s) => s.purpose),
    );
    expect(rows.map((r) => r.id).sort()).toEqual([...ids].sort());
    await until(
      async () => (await t.admin('underwriting_cases').whereIn('application_id', ids)).length === ids.length,
    );
    const waiting = await t.admin('outbox_events').whereIn('aggregate_id', ids).whereNull('published_at');
    expect(waiting).toEqual([]);
    expect((await chain()).valid).toBe(true);
    expect([api.child.exitCode, worker.child.exitCode]).toEqual([null, null]);
  }, 180_000);
});

/** The worker's database URL through the same proxy as the API's. */
function workerUrl() {
  const url = new URL(process.env.WORKER_DATABASE_URL ?? '');
  const via = new URL(postgres.url());
  url.host = via.host;
  return url.toString();
}
