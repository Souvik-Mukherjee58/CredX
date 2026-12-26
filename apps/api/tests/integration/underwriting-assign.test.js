// Stuck cases (finish run, task 1): POST /underwriting/cases/{id}/assign moves a claimed case to another active member who
// holds underwriting:decide, or back to the queue, with the claim's locks, If-Match, idempotency and audit. Deactivating
// a member, or a role change that takes underwriting:decide away, returns their claimed cases to the queue in the same
// transaction. A returned case may be reassigned; its approval still needs a checker who is neither maker.
import { randomUUID } from 'node:crypto';
import { addMember, bearer } from '../helpers/harness.js';
import { inOrgTx } from '../../src/platform/db.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

/** A fresh member (deactivation tests use their own). @param {string} role */
const member = (role) => addMember(w.t.api(), w.o.token, role);

/** @param {string} userId */
const memberVersion = async (userId) =>
  (await w.t.admin('memberships').where({ organization_id: w.o.orgId, user_id: userId }).first('version'))
    .version;

/** @param {string} userId */
async function deactivate(userId) {
  return w.t
    .api()
    .post(`/api/v1/users/${userId}/deactivate`)
    .set(bearer(w.o.token))
    .set('If-Match', `"${await memberVersion(userId)}"`)
    .send({});
}

/** @param {string} userId @param {string} role */
async function changeRole(userId, role) {
  return w.t
    .api()
    .patch(`/api/v1/users/${userId}/role`)
    .set(bearer(w.o.token))
    .set('If-Match', `"${await memberVersion(userId)}"`)
    .send({ role });
}

/** @param {{ id: string, version: number }} kase @param {string | null} assigneeId @param {string} [token] */
const assign = (kase, assigneeId, token = w.as.SENIOR_UNDERWRITER.token) =>
  w.act(`${kase.id}/assign`, token, kase.version, { assigneeId });

/** @param {string} id */
const caseRow = (id) => w.t.admin('underwriting_cases').where({ id }).first();

describe('POST /underwriting/cases/{id}/assign', () => {
  it('moves a claimed case to another member who can decide, audited, and replays under its key', async () => {
    const { kase } = await w.claimed();
    const key = randomUUID();
    const send = () =>
      w.t
        .api()
        .post(`/api/v1/underwriting/cases/${kase.id}/assign`)
        .set(bearer(w.as.SENIOR_UNDERWRITER.token))
        .set('If-Match', `"${kase.version}"`)
        .set('Idempotency-Key', key)
        .send({ assigneeId: w.as.UNDERWRITER_2.userId });
    const res = await send();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      status: 'CLAIMED',
      assigneeId: w.as.UNDERWRITER_2.userId,
      version: kase.version + 1,
    });
    expect(res.headers.etag).toBe(`"${kase.version + 1}"`);
    const replay = await send();
    expect([replay.status, replay.body.data.version]).toEqual([200, kase.version + 1]);
    const audits = await w.t
      .admin('audit_events')
      .where({ entity_id: kase.id, action: 'underwriting_case.assigned' });
    expect(audits).toHaveLength(1);
    expect(audits[0].after).toMatchObject({ assigneeId: w.as.UNDERWRITER_2.userId });
    expect(audits[0].before).toMatchObject({ assigneeId: w.as.UNDERWRITER.userId });
    // The new assignee decides; the old one no longer can.
    const old = await w.decide(res.body.data, w.as.UNDERWRITER.token, {
      decision: 'REJECT',
      reasonCodes: ['LOW_INCOME'],
    });
    expect(old.status).toBe(409);
  });

  it('returns a claimed case to the queue when assigneeId is null', async () => {
    const { kase } = await w.claimed();
    const res = await assign(kase, null);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'QUEUED', assigneeId: null });
    expect((await w.claim(res.body.data, w.as.UNDERWRITER_2.token)).status).toBe(200);
  });

  it('refuses a target who cannot decide, is deactivated or is not a member (422)', async () => {
    const { kase } = await w.claimed();
    const gone = await member('UNDERWRITER');
    expect((await deactivate(gone.userId)).status).toBe(200);
    for (const target of [w.as.CREDIT_ANALYST.userId, w.as.AUDITOR.userId, gone.userId, randomUUID()]) {
      const res = await assign(kase, target);
      expect([res.status, res.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    }
    expect(await caseRow(kase.id)).toMatchObject({ status: 'CLAIMED', assignee_id: w.as.UNDERWRITER.userId });
  });

  it('needs underwriting:assign (403), a claimed case (409) and the current version (409)', async () => {
    const { kase } = await w.claimed();
    expect((await assign(kase, w.as.UNDERWRITER_2.userId, w.as.UNDERWRITER.token)).status).toBe(403);
    const stale = await assign({ ...kase, version: kase.version - 1 }, w.as.UNDERWRITER_2.userId);
    expect([stale.status, stale.body.error.code]).toEqual([409, 'VERSION_MISMATCH']);
    const { kase: open } = await w.queued();
    const notClaimed = await assign(open, w.as.UNDERWRITER_2.userId);
    expect([notClaimed.status, notClaimed.body.error.code]).toEqual([409, 'INVALID_STATE_TRANSITION']);
    const missing = await assign({ id: randomUUID(), version: 1 }, null);
    expect(missing.status).toBe(404);
  });

  it('GET /underwriting/assignees lists the active members who can decide, to holders of underwriting:assign', async () => {
    const gone = await member('UNDERWRITER');
    expect((await deactivate(gone.userId)).status).toBe(200);
    const res = await w.t
      .api()
      .get('/api/v1/underwriting/assignees')
      .set(bearer(w.as.SENIOR_UNDERWRITER.token));
    expect(res.status).toBe(200);
    const ids = res.body.data.map((/** @type {{ userId: string }} */ m) => m.userId);
    expect(ids).toEqual(expect.arrayContaining([w.as.UNDERWRITER.userId, w.as.SENIOR_2.userId]));
    expect(ids).not.toContain(w.as.CREDIT_ANALYST.userId);
    expect(ids).not.toContain(w.as.AUDITOR.userId);
    expect(ids).not.toContain(gone.userId);
    expect(Object.keys(res.body.data[0]).sort()).toEqual(['fullName', 'userId']);
    const plain = await w.t.api().get('/api/v1/underwriting/assignees').set(bearer(w.as.UNDERWRITER.token));
    expect(plain.status).toBe(403);
  });

  it('the case screen offers assign to a holder of underwriting:assign', async () => {
    const { kase } = await w.claimed();
    const senior = await w.t
      .api()
      .get(`/api/v1/underwriting/cases/${kase.id}`)
      .set(bearer(w.as.SENIOR_UNDERWRITER.token));
    expect(senior.body.data.case.allowedActions).toContain('assign');
    const other = await w.t
      .api()
      .get(`/api/v1/underwriting/cases/${kase.id}`)
      .set(bearer(w.as.UNDERWRITER_2.token));
    expect(other.body.data.case.allowedActions).not.toContain('assign');
  });
});

describe('a member who can no longer decide gives their claimed cases back', () => {
  it('deactivation returns every claimed case of the member to the queue, in the same transaction', async () => {
    const leaver = await member('UNDERWRITER');
    const a = await w.claimed(leaver);
    const b = await w.claimed(leaver);
    const res = await deactivate(leaver.userId);
    expect(res.status).toBe(200);
    for (const { kase } of [a, b])
      expect(await caseRow(kase.id)).toMatchObject({ status: 'QUEUED', assignee_id: null });
    const audits = await w.t
      .admin('audit_events')
      .whereIn('entity_id', [a.kase.id, b.kase.id])
      .where({ action: 'underwriting_case.released' });
    expect(audits).toHaveLength(2);
  });

  it('a failure in the release rolls the deactivation back with it', async () => {
    const leaver = await member('UNDERWRITER');
    const { kase } = await w.claimed(leaver);
    await w.t.admin.raw(`
      CREATE OR REPLACE FUNCTION test_fail_release() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.id = '${kase.id}' AND NEW.status = 'QUEUED' THEN RAISE EXCEPTION 'injected'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER trg_test_fail_release BEFORE UPDATE ON underwriting_cases
      FOR EACH ROW EXECUTE FUNCTION test_fail_release();`);
    try {
      expect((await deactivate(leaver.userId)).status).toBe(500);
    } finally {
      await w.t.admin.raw(
        'DROP TRIGGER trg_test_fail_release ON underwriting_cases; DROP FUNCTION test_fail_release();',
      );
    }
    const m = await w.t
      .admin('memberships')
      .where({ organization_id: w.o.orgId, user_id: leaver.userId })
      .first();
    expect(m.status).toBe('ACTIVE');
    expect(await caseRow(kase.id)).toMatchObject({ status: 'CLAIMED', assignee_id: leaver.userId });
  });

  it('a role change that removes underwriting:decide releases; one that keeps it does not', async () => {
    const moved = await member('UNDERWRITER');
    const promoted = await member('UNDERWRITER');
    const lost = await w.claimed(moved);
    const kept = await w.claimed(promoted);
    expect((await changeRole(moved.userId, 'AUDITOR')).status).toBe(200);
    expect((await changeRole(promoted.userId, 'SENIOR_UNDERWRITER')).status).toBe(200);
    expect(await caseRow(lost.kase.id)).toMatchObject({ status: 'QUEUED', assignee_id: null });
    expect(await caseRow(kept.kase.id)).toMatchObject({ status: 'CLAIMED', assignee_id: promoted.userId });
  });

  it('a referral waiting for a checker stays with its checker queue when its maker leaves', async () => {
    const leaver = await member('UNDERWRITER');
    const { kase } = await w.claimed(leaver);
    const referred = await w.decide(kase, leaver.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['ABOVE_LIMIT'],
    });
    expect(referred.status).toBe(200);
    expect((await deactivate(leaver.userId)).status).toBe(200);
    expect(await caseRow(kase.id)).toMatchObject({ status: 'PENDING_APPROVAL', maker_id: leaver.userId });
    // Returned after the maker left: to the queue, never to the leaver; the maker stays recorded.
    const back = await w.act(`${kase.id}/checker-return`, w.as.SENIOR_2.token, referred.body.data.version, {
      reason: 'Verify employer',
    });
    expect(back.body.data).toMatchObject({ status: 'QUEUED', assigneeId: null, makerId: leaver.userId });
  });

  it('checker return racing the maker’s deactivation never leaves the case with the leaver', async () => {
    for (let i = 0; i < 4; i += 1) {
      const maker = await member('UNDERWRITER');
      const { kase } = await w.claimed(maker);
      const referred = await w.decide(kase, maker.token, {
        decision: 'REFER_TO_CHECKER',
        reasonCodes: ['ABOVE_LIMIT'],
      });
      const [back, d] = await Promise.all([
        w.act(`${kase.id}/checker-return`, w.as.SENIOR_2.token, referred.body.data.version, {
          reason: 'Verify employer',
        }),
        deactivate(maker.userId),
      ]);
      expect([back.status, d.status]).toEqual([200, 200]);
      expect(await caseRow(kase.id)).toMatchObject({ status: 'QUEUED', assignee_id: null });
    }
  });
});

describe('a returned case reassigned after its maker leaves', () => {
  it('the new assignee is responsible, but a checker who is neither maker must approve', async () => {
    const first = await member('SENIOR_UNDERWRITER');
    const { kase } = await w.claimed(first);
    const referred = await w.decide(kase, first.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['ABOVE_LIMIT'],
    });
    const returned = await w.act(
      `${kase.id}/checker-return`,
      w.as.SENIOR_2.token,
      referred.body.data.version,
      {
        reason: 'Verify employer',
      },
    );
    expect(returned.body.data).toMatchObject({ status: 'CLAIMED', assigneeId: first.userId });
    const moved = await assign(returned.body.data, w.as.UNDERWRITER_2.userId);
    expect(moved.status).toBe(200);
    const alone = await w.decide(moved.body.data, w.as.UNDERWRITER_2.token, {
      decision: 'APPROVE',
      reasonCodes: ['OK_CODE'],
    });
    expect([alone.status, alone.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    const again = await w.decide(moved.body.data, w.as.UNDERWRITER_2.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['FIXED_EMPLOYER'],
    });
    expect(again.body.data).toMatchObject({ status: 'PENDING_APPROVAL', makerId: w.as.UNDERWRITER_2.userId });
    const byFirst = await w.act(`${kase.id}/checker-approve`, first.token, again.body.data.version);
    expect([byFirst.status, byFirst.body.error?.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    const byNew = await w.act(
      `${kase.id}/checker-approve`,
      w.as.UNDERWRITER_2.token,
      again.body.data.version,
    );
    expect(byNew.status).toBe(403);
    // The database refuses a checker decision by an earlier maker of the case, whatever the service does.
    await expect(
      inOrgTx(w.t.stores.db, w.o.orgId, (tx) =>
        tx('underwriting_decisions').insert({
          organization_id: w.o.orgId,
          id: randomUUID(),
          case_id: kase.id,
          application_id: kase.applicationId,
          kind: 'CHECKER_APPROVE',
          decided_by: first.userId,
          maker_id: w.as.UNDERWRITER_2.userId,
          reason_codes: ['CHECKER_APPROVED'],
          case_version: 99,
        }),
      ),
    ).rejects.toThrow(/earlier maker/);
    const ok = await w.act(`${kase.id}/checker-approve`, w.as.SENIOR_2.token, again.body.data.version);
    expect([ok.status, ok.body.data.outcome]).toEqual([200, 'APPROVED']);
  });
});

describe('races between assign, claim, decide, deactivate and withdraw', () => {
  const ROUNDS = 4;

  /** Every case of the organization claimed by a deactivated member: there must be none. */
  async function claimedByLeavers() {
    return w.t
      .admin('underwriting_cases as c')
      .join('memberships as m', function on() {
        this.on('m.organization_id', 'c.organization_id').andOn('m.user_id', 'c.assignee_id');
      })
      .where({ 'c.organization_id': w.o.orgId, 'c.status': 'CLAIMED', 'm.status': 'DEACTIVATED' })
      .select('c.id');
  }

  it('assign to a member racing that member’s deactivation never leaves the case with a leaver', async () => {
    for (let i = 0; i < ROUNDS; i += 1) {
      const target = await member('UNDERWRITER');
      const { kase } = await w.claimed();
      const [a, d] = await Promise.all([assign(kase, target.userId), deactivate(target.userId)]);
      expect([200, 422]).toContain(a.status);
      expect(d.status).toBe(200);
    }
    expect(await claimedByLeavers()).toEqual([]);
  });

  it('claim racing the claimer’s deactivation never leaves the case with a leaver', async () => {
    for (let i = 0; i < ROUNDS; i += 1) {
      const claimer = await member('UNDERWRITER');
      const { kase } = await w.queued();
      const [c, d] = await Promise.all([w.claim(kase, claimer.token), deactivate(claimer.userId)]);
      expect([200, 401, 422]).toContain(c.status);
      expect(d.status).toBe(200);
    }
    expect(await claimedByLeavers()).toEqual([]);
  });

  it('decide racing the decider’s deactivation: decided, or back in the queue; never a 500', async () => {
    for (let i = 0; i < ROUNDS; i += 1) {
      const maker = await member('UNDERWRITER');
      const { kase } = await w.claimed(maker);
      const [dec, d] = await Promise.all([
        w.decide(kase, maker.token, { decision: 'REJECT', reasonCodes: ['LOW_INCOME'] }),
        deactivate(maker.userId),
      ]);
      expect([200, 401, 409]).toContain(dec.status);
      expect(d.status).toBe(200);
      const row = await caseRow(kase.id);
      expect(row.status).toBe(dec.status === 200 ? 'DECIDED' : 'QUEUED');
    }
  });

  it('assign racing decide and claim on one version: exactly one wins', async () => {
    for (let i = 0; i < ROUNDS; i += 1) {
      const { kase } = await w.claimed();
      const results = await Promise.all([
        assign(kase, w.as.UNDERWRITER_2.userId),
        w.decide(kase, w.as.UNDERWRITER.token, { decision: 'REJECT', reasonCodes: ['LOW_INCOME'] }),
        assign(kase, null),
      ]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.every((r) => [200, 409].includes(r.status))).toBe(true);
    }
  });

  it('assign racing withdraw: one wins and a withdrawn application leaves its case closed', async () => {
    for (let i = 0; i < ROUNDS; i += 1) {
      const { app, kase } = await w.claimed();
      const current = await w.t.api().get(`/api/v1/loan-applications/${app.id}`).set(bearer(w.o.token));
      const [a, wd] = await Promise.all([
        assign(kase, w.as.UNDERWRITER_2.userId),
        w.t
          .api()
          .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
          .set(bearer(w.o.token))
          .set('If-Match', `"${current.body.data.version}"`)
          .send({ reason: 'Borrower withdrew' }),
      ]);
      expect(wd.status).toBe(200);
      expect([200, 409]).toContain(a.status);
      expect(await caseRow(kase.id)).toMatchObject({ status: 'CLOSED', outcome: 'WITHDRAWN' });
    }
  });
});
