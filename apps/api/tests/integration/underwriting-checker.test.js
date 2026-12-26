// FR-UW-04 maker-checker (SDE-3 hardening, task 4): a referral waits for a checker who is not its maker. The service
// refuses the maker (422) and the database refuses the same through CHECK constraints on the case and the decision.
import { randomUUID } from 'node:crypto';
import { inOrgTx } from '../../src/platform/db.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

describe('FR-UW-04 maker-checker', () => {
  /** A case a senior underwriter claimed and referred to a checker. */
  async function referred(maker = w.as.SENIOR_UNDERWRITER) {
    const { app, kase } = await w.claimed(maker);
    const res = await w.decide(kase, maker.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['ABOVE_LIMIT'],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('PENDING_APPROVAL');
    return { app, kase: res.body.data };
  }

  it('the maker cannot approve their own referral (422), even holding the checker permission', async () => {
    const { app, kase } = await referred();
    const self = await w.act(`${kase.id}/checker-approve`, w.as.SENIOR_UNDERWRITER.token, kase.version);
    expect([self.status, self.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    expect(await w.appStatus(app.id)).toBe('PENDING_APPROVAL');
  });

  it('another senior underwriter approves as checker; the case records maker and checker', async () => {
    const { app, kase } = await referred();
    const res = await w.act(`${kase.id}/checker-approve`, w.as.SENIOR_2.token, kase.version);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      outcome: 'APPROVED',
      makerId: w.as.SENIOR_UNDERWRITER.userId,
      checkerId: w.as.SENIOR_2.userId,
    });
    expect(await w.appStatus(app.id)).toBe('APPROVED');
  });

  it('an underwriter without the checker permission gets 403; two checkers together: one wins', async () => {
    const { kase } = await referred(w.as.UNDERWRITER);
    expect((await w.act(`${kase.id}/checker-approve`, w.as.UNDERWRITER_2.token, kase.version)).status).toBe(
      403,
    );
    const both = await Promise.all([
      w.act(`${kase.id}/checker-approve`, w.as.SENIOR_UNDERWRITER.token, kase.version),
      w.act(`${kase.id}/checker-approve`, w.as.SENIOR_2.token, kase.version),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('checker return needs a reason and sends the case back to its maker', async () => {
    const { app, kase } = await referred(w.as.UNDERWRITER);
    const bare = await w.act(`${kase.id}/checker-return`, w.as.SENIOR_2.token, kase.version, {});
    expect(bare.status).toBe(400);
    const res = await w.act(`${kase.id}/checker-return`, w.as.SENIOR_2.token, kase.version, {
      reason: 'Verify employer',
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'CLAIMED', assigneeId: w.as.UNDERWRITER.userId });
    expect(await w.appStatus(app.id)).toBe('IN_UNDERWRITING');
    // Review round 1, finding 5: a returned case cannot be approved by its maker alone; it can be referred again.
    const alone = await w.decide(res.body.data, w.as.UNDERWRITER.token, {
      decision: 'APPROVE',
      reasonCodes: ['OK_CODE'],
    });
    expect([alone.status, alone.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    const again = await w.decide(res.body.data, w.as.UNDERWRITER.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['FIXED_EMPLOYER'],
    });
    expect(again.body.data.status).toBe('PENDING_APPROVAL');
    const approved = await w.act(`${kase.id}/checker-approve`, w.as.SENIOR_2.token, again.body.data.version);
    expect(approved.body.data.outcome).toBe('APPROVED');
  });

  it('review round 1, finding 4: a checker approving against a DECLINE needs a justification and is an override', async () => {
    const { kase: claimedCase } = await w.claimed(w.as.UNDERWRITER);
    await w.t.admin('underwriting_cases').where({ id: claimedCase.id }).update({ recommendation: 'DECLINE' });
    const ref = await w.decide(claimedCase, w.as.UNDERWRITER.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['NEEDS_SECOND_VIEW'],
    });
    const pending = ref.body.data;
    const bare = await w.act(`${pending.id}/checker-approve`, w.as.SENIOR_2.token, pending.version);
    expect([bare.status, bare.body.error.details?.[0]?.path]).toEqual([400, 'justification']);
    const ok = await w.act(`${pending.id}/checker-approve`, w.as.SENIOR_2.token, pending.version, {
      justification: 'Income verified directly with the employer',
    });
    expect(ok.status).toBe(200);
    const row = await w.t
      .admin('underwriting_decisions')
      .where({ case_id: pending.id, kind: 'CHECKER_APPROVE' })
      .first();
    expect([row.is_override, row.justification]).toEqual([
      true,
      'Income verified directly with the employer',
    ]);
  });

  it('the database refuses a checker who is the maker, on the case and on the decision', async () => {
    const { kase } = await referred(w.as.UNDERWRITER);
    const onCase = inOrgTx(w.t.stores.db, w.o.orgId, (tx) =>
      tx('underwriting_cases').where({ id: kase.id }).update({ checker_id: w.as.UNDERWRITER.userId }),
    );
    await expect(onCase).rejects.toMatchObject({ code: '23514' });
    const onDecision = inOrgTx(w.t.stores.db, w.o.orgId, (tx) =>
      tx('underwriting_decisions').insert({
        organization_id: w.o.orgId,
        id: randomUUID(),
        case_id: kase.id,
        application_id: kase.applicationId,
        kind: 'CHECKER_APPROVE',
        decided_by: w.as.UNDERWRITER.userId,
        maker_id: w.as.UNDERWRITER.userId,
        reason_codes: ['SELF'],
        case_version: kase.version,
      }),
    );
    await expect(onDecision).rejects.toMatchObject({ code: '23514' });
  });

  it('the database refuses a referred case approved without a checker, and an unflagged approval against DECLINE', async () => {
    const { kase } = await referred(w.as.UNDERWRITER);
    const alone = inOrgTx(w.t.stores.db, w.o.orgId, (tx) =>
      tx('underwriting_cases').where({ id: kase.id }).update({ status: 'DECIDED', outcome: 'APPROVED' }),
    );
    await expect(alone).rejects.toMatchObject({ code: '23514' });
    const unflagged = inOrgTx(w.t.stores.db, w.o.orgId, (tx) =>
      tx('underwriting_decisions').insert({
        organization_id: w.o.orgId,
        id: randomUUID(),
        case_id: kase.id,
        application_id: kase.applicationId,
        kind: 'CHECKER_APPROVE',
        decided_by: w.as.SENIOR_2.userId,
        maker_id: w.as.UNDERWRITER.userId,
        reason_codes: ['CHECKER_APPROVED'],
        recommendation: 'DECLINE',
        case_version: kase.version,
      }),
    );
    await expect(unflagged).rejects.toMatchObject({ code: '23514' });
  });
});
