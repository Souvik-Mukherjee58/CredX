// FR-AUD-02 tamper evidence: the per-tenant hash chain verifies after normal activity, and a
// change made behind the application's back (trigger disabled by the table owner) is detected by both the API
// route and the verify command, at the exact event changed.
import { randomUUID } from 'node:crypto';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  addMember,
  createAdminDb,
} from '../helpers/harness.js';
import { eventHash } from '../../src/modules/audit/audit.chain.js';
import { verifyAll } from '../../scripts/verify-audit.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** The table owner (migration role): the only role able to disable the append-only trigger. */
let owner;

beforeAll(async () => {
  t = await createTestApp();
  owner = createAdminDb();
});
afterAll(async () => {
  await owner.destroy();
  await t.close();
});

/** Rewrites one event's `after` with the trigger off, as an attacker with owner rights could. @param {string} orgId @param {number} seq */
async function tamper(orgId, seq) {
  await owner.transaction(async (tx) => {
    await tx.raw('ALTER TABLE audit_events DISABLE TRIGGER USER');
    await tx('audit_events')
      .where({ organization_id: orgId, seq })
      .update({ after: JSON.stringify({ forged: true }) });
    await tx.raw('ALTER TABLE audit_events ENABLE TRIGGER USER');
  });
}

describe('FR-AUD-02 audit hash chain', () => {
  it('verifies an untouched chain through the API and the command', async () => {
    const o = await registerOrg(t.api());
    await seedLending(t.api(), o.token, 'AUDTA1234F');
    const res = await t.api().get('/api/v1/audit-events/verify').set(bearer(o.token));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ valid: true, brokenAtSeq: null });
    expect(res.body.data.checked).toBeGreaterThanOrEqual(3);
    const [cli] = await verifyAll(t.stores.db, o.orgId);
    expect(cli).toEqual({ orgId: o.orgId, valid: true, checked: res.body.data.checked, brokenAtSeq: null });
  });

  it('detects a rewritten event and names its sequence; other tenants stay valid', async () => {
    const victim = await registerOrg(t.api());
    await seedLending(t.api(), victim.token, 'AUDTB1234F');
    const bystander = await registerOrg(t.api());
    await tamper(victim.orgId, 2);
    const failedChecks = async () =>
      /^credx_audit_checks_failed_total (\d+)$/m.exec((await t.api().get('/metrics')).text)?.[1];
    expect(await failedChecks()).toBe('0');
    const res = await t.api().get('/api/v1/audit-events/verify').set(bearer(victim.token));
    expect(res.body.data).toMatchObject({ valid: false, brokenAtSeq: '2', checked: 1 });
    expect(await failedChecks()).toBe('1');
    const results = await verifyAll(t.stores.db, null);
    expect(results.find((r) => r.orgId === victim.orgId)).toMatchObject({ valid: false, brokenAtSeq: '2' });
    expect(results.find((r) => r.orgId === bystander.orgId)).toMatchObject({ valid: true });
    // verifyAll walks every tenant of the database, so its time grows with the (shared, never reset) test database:
    // the bound is the work, not a fixed 30 s.
  }, 300_000);

  it('a deleted event breaks the chain at the gap', async () => {
    const o = await registerOrg(t.api());
    await seedLending(t.api(), o.token, 'AUDTC1234F');
    await owner.transaction(async (tx) => {
      await tx.raw('ALTER TABLE audit_events DISABLE TRIGGER USER');
      await tx('audit_events').where({ organization_id: o.orgId, seq: 2 }).delete();
      await tx.raw('ALTER TABLE audit_events ENABLE TRIGGER USER');
    });
    const [r] = await verifyAll(t.stores.db, o.orgId);
    expect(r).toMatchObject({ valid: false, brokenAtSeq: '3' });
  });

  it('deleting the newest events is a break at the first missing seq (the walk must reach the head)', async () => {
    const o = await registerOrg(t.api());
    await seedLending(t.api(), o.token, 'AUDTD1234F');
    const head = await owner('audit_chain_heads').where({ chain_key: o.orgId }).first('last_seq');
    const last = Number(head.last_seq);
    await owner.transaction(async (tx) => {
      await tx.raw('ALTER TABLE audit_events DISABLE TRIGGER USER');
      await tx('audit_events')
        .where({ organization_id: o.orgId })
        .where('seq', '>=', last - 1)
        .delete();
      await tx.raw('ALTER TABLE audit_events ENABLE TRIGGER USER');
    });
    const [r] = await verifyAll(t.stores.db, o.orgId);
    expect(r).toMatchObject({ valid: false, brokenAtSeq: String(last - 1), checked: last - 2 });
    const res = await t.api().get('/api/v1/audit-events/verify').set(bearer(o.token));
    expect(res.body.data).toMatchObject({ valid: false, brokenAtSeq: String(last - 1) });
  });

  it('the platform chain is verified when every chain is checked', async () => {
    const results = await verifyAll(t.stores.db, null);
    const platform = results.find((r) => r.orgId === 'platform');
    expect(platform).toBeDefined();
    expect(platform?.valid).toBe(true);
  });

  it('only audit:read roles may verify (an analyst gets 403)', async () => {
    const o = await registerOrg(t.api());
    const analyst = await addMember(t.api(), o.token, 'CREDIT_ANALYST');
    expect((await t.api().get('/api/v1/audit-events/verify').set(bearer(analyst.token))).status).toBe(403);
  });
});

describe('threat T-18: who did it, and in which session', () => {
  it('every event of a signed-in request names the session of its access token', async () => {
    const o = await registerOrg(t.api());
    await seedLending(t.api(), o.token, 'AUDTS1234F');
    const { sid } = JSON.parse(Buffer.from(o.token.split('.')[1], 'base64url').toString());
    const events = await t
      .admin('audit_events')
      .where({ organization_id: o.orgId })
      .whereNot({ action: 'organization.registered' }) // before the first session exists
      .select('action', 'session_family_id');
    expect(events.length).toBeGreaterThan(1);
    for (const e of events) expect(e).toEqual({ action: e.action, session_family_id: sid });
  });
});

describe('a request id in upper case', () => {
  const upper = '0190ABCD-ABCD-7ABC-8ABC-ABCDEFABCDEF';

  it('does not break a chain, whoever sends it: PostgreSQL gives UUIDs back in lower case', async () => {
    const o = await registerOrg(t.api());
    const renamed = await t
      .api()
      .patch('/api/v1/organizations/current')
      .set({ ...bearer(o.token), 'If-Match': '"1"', 'X-Request-Id': upper })
      .send({ name: 'Renamed' });
    expect([renamed.status, renamed.headers['x-request-id']]).toEqual([200, upper.toLowerCase()]);
    // Signed out: a refused login is an event of the tenant, or of the platform when nobody has that address.
    for (const email of [o.session.user.email, `nobody-${o.orgId}@example.com`]) {
      const refused = await t
        .api()
        .post('/api/v1/auth/login')
        .set('X-Request-Id', upper)
        .send({ email, password: 'not-the-password-at-all' });
      expect(refused.status).toBe(401);
    }
    const res = await t.api().get('/api/v1/audit-events/verify').set(bearer(o.token));
    expect(res.body.data).toMatchObject({ valid: true, brokenAtSeq: null });
    const events = await t.admin('audit_events').whereNull('organization_id').orderBy('seq', 'desc').limit(1);
    expect(events[0].request_id).toBe(upper.toLowerCase());
    const before = await t
      .admin('audit_events')
      .where({ seq: String(BigInt(events[0].seq) - 1n) })
      .whereNull('organization_id')
      .first('hash');
    expect(eventHash(events[0], before?.hash ?? null).equals(events[0].hash)).toBe(true);
  });
});

it('a long chain is read in parts, and a break is found on either side of a part', async () => {
  const o = await registerOrg(t.api());
  const head = await t.admin('audit_chain_heads').where({ chain_key: o.orgId }).first();
  let [seq, prev] = [Number(head.last_seq), head.last_hash];
  const rows = Array.from({ length: 2500 }, () => {
    const event = {
      id: randomUUID(),
      organization_id: o.orgId,
      seq: (seq += 1),
      at: new Date(),
      actor_type: 'SYSTEM',
      actor_id: null,
      session_family_id: null,
      action: 'test.happened',
      entity_type: 'test',
      entity_id: null,
      before: null,
      after: null,
      request_id: null,
    };
    const row = { ...event, prev_hash: prev, hash: eventHash(event, prev) };
    prev = row.hash;
    return row;
  });
  await t.admin.batchInsert('audit_events', rows, 500);
  await t.admin('audit_chain_heads').where({ chain_key: o.orgId }).update({ last_seq: seq, last_hash: prev });

  let largest = 0;
  const measure = (/** @type {unknown} */ res) => {
    if (Array.isArray(res)) largest = Math.max(largest, res.length);
  };
  t.stores.db.on('query-response', measure);
  const verify = async () => (await verifyAll(t.stores.db, o.orgId))[0];
  expect(await verify()).toEqual({ orgId: o.orgId, valid: true, checked: seq, brokenAtSeq: null });
  t.stores.db.off('query-response', measure);
  expect(largest).toBeLessThanOrEqual(1000);
  for (const broken of [2001, 2000, 1001, 1000]) {
    await tamper(o.orgId, broken);
    expect(await verify()).toMatchObject({
      valid: false,
      checked: broken - 1,
      brokenAtSeq: String(broken),
    });
  }
});
