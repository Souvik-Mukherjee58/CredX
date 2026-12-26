// Approval limit (finish run, task 3): a loan product may carry a maker approval limit. Above it a maker cannot approve
// or conditionally approve alone and must refer to a checker. The limit and the amount are copied to the case when it
// is queued, and the service and the database both enforce them. No limit means the earlier behaviour.
import { randomUUID } from 'node:crypto';
import { bearer } from '../helpers/harness.js';
import { inOrgTx } from '../../src/platform/db.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

const LIMIT = '50000000';
const inr = (/** @type {string} */ amountMinor) => ({ amountMinor, currency: 'INR' });
const APPROVE = { decision: 'APPROVE', reasonCodes: ['INCOME_VERIFIED'] };
const CONDITIONAL = {
  decision: 'APPROVE_WITH_CONDITIONS',
  reasonCodes: ['INCOME_VERIFIED'],
  conditions: ['Salary slip'],
};

/** A claimed case for `amountMinor` on a product with `limitMinor`. @param {string} amountMinor @param {string | null} limitMinor */
const claimedFor = (amountMinor, limitMinor = LIMIT) =>
  w.claimed(w.as.UNDERWRITER, { amountMinor, limitMinor });

/** @param {string} id */
const caseRow = (id) => w.t.admin('underwriting_cases').where({ id }).first();

/** Runs SQL as the application role in the test organization. @param {(tx: import('knex').Knex.Transaction) => Promise<unknown>} fn */
const asApp = (fn) => inOrgTx(w.t.stores.db, w.o.orgId, fn);

describe('the product limit', () => {
  it('is optional, in the organization currency, and can be removed', async () => {
    const app = await w.submitted({ limitMinor: LIMIT });
    const product = await w.t.admin('loan_products').where({ id: app.productId }).first();
    expect(product.maker_approval_limit_minor).toBe(LIMIT);
    const list = await w.t.api().get('/api/v1/loan-products?limit=100').set(bearer(w.o.token));
    const dto = list.body.data.find((/** @type {{ id: string }} */ p) => p.id === app.productId);
    expect(dto.makerApprovalLimit).toEqual(inr(LIMIT));
    const none = await w.setLimit({ id: app.productId }, null);
    expect(none.makerApprovalLimit).toBeNull();
    const usd = await w.t
      .api()
      .patch(`/api/v1/loan-products/${app.productId}`)
      .set(bearer(w.o.token))
      .set('If-Match', `"${none.version}"`)
      .send({ makerApprovalLimit: { amountMinor: LIMIT, currency: 'USD' } });
    expect([usd.status, usd.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
    const bad = await w.t
      .api()
      .patch(`/api/v1/loan-products/${app.productId}`)
      .set(bearer(w.o.token))
      .set('If-Match', `"${none.version}"`)
      .send({ makerApprovalLimit: { amountMinor: '-1', currency: 'INR' } });
    expect(bad.status).toBe(400);
  });

  it('is copied with the amount to the case when the case is queued', async () => {
    const { kase } = await w.queued({ amountMinor: '40000000', limitMinor: LIMIT });
    expect(kase).toMatchObject({ amount: inr('40000000'), approvalLimit: inr(LIMIT) });
    expect(await caseRow(kase.id)).toMatchObject({ amount_minor: '40000000', approval_limit_minor: LIMIT });
  });
});

describe('a maker decision against the copied limit', () => {
  it.each([
    ['just below', '49999999'],
    ['equal to', LIMIT],
  ])('an amount %s the limit is approved by the maker alone', async (_label, amount) => {
    const { app, kase } = await claimedFor(amount);
    expect(kase.allowedActions).toContain('approve');
    const res = await w.decide(kase, w.as.UNDERWRITER.token, APPROVE);
    expect([res.status, res.body.data.outcome]).toEqual([200, 'APPROVED']);
    expect(await w.appStatus(app.id)).toBe('APPROVED');
  });

  it('an amount just above the limit cannot be approved or conditionally approved alone (422)', async () => {
    const { app, kase } = await claimedFor('50000001');
    expect(kase.allowedActions).toEqual(['reject', 'refer_to_checker']);
    for (const body of [APPROVE, CONDITIONAL]) {
      const res = await w.decide(kase, w.as.UNDERWRITER.token, body);
      expect([res.status, res.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
      expect(res.body.error.message).toMatch(/approval limit/);
    }
    expect(await w.appStatus(app.id)).toBe('IN_UNDERWRITING');
    const referred = await w.decide(kase, w.as.UNDERWRITER.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['ABOVE_LIMIT'],
    });
    expect(referred.status).toBe(200);
    const checked = await w.act(
      `${kase.id}/checker-approve`,
      w.as.SENIOR_2.token,
      referred.body.data.version,
    );
    expect([checked.status, checked.body.data.outcome]).toEqual([200, 'APPROVED']);
  });

  it('above the limit a maker may still reject alone', async () => {
    const { kase } = await claimedFor('90000000');
    const res = await w.decide(kase, w.as.UNDERWRITER.token, {
      decision: 'REJECT',
      reasonCodes: ['LOW_INCOME'],
    });
    expect([res.status, res.body.data.outcome]).toEqual([200, 'REJECTED']);
  });

  it('a product without a limit keeps the earlier behaviour: the maker approves any amount', async () => {
    const { kase } = await claimedFor('99999999', null);
    expect(kase.approvalLimit).toBeNull();
    expect((await w.decide(kase, w.as.UNDERWRITER.token, APPROVE)).status).toBe(200);
  });

  it('a limit changed after queueing does not change the case: the copy decides', async () => {
    const raised = await claimedFor('50000001');
    await w.setLimit({ id: raised.app.productId }, '90000000');
    const refused = await w.decide(raised.kase, w.as.UNDERWRITER.token, APPROVE);
    expect(refused.status).toBe(422);
    const lowered = await claimedFor('45000000');
    await w.setLimit({ id: lowered.app.productId }, '1000000');
    const ok = await w.decide(lowered.kase, w.as.UNDERWRITER.token, APPROVE);
    expect(ok.status).toBe(200);
    expect(await caseRow(lowered.kase.id)).toMatchObject({ approval_limit_minor: LIMIT });
  });
});

describe('the database refuses direct SQL that bypasses the limit', () => {
  it('a maker approval above the limit without a checker is refused', async () => {
    const { kase } = await claimedFor('50000001');
    for (const outcome of ['APPROVED', 'CONDITIONALLY_APPROVED'])
      await expect(
        asApp((tx) =>
          tx('underwriting_cases').where({ id: kase.id }).update({ status: 'DECIDED', outcome, version: 99 }),
        ),
      ).rejects.toThrow(/approval_limit|checker approval/);
  });

  it('a forged checker with no recorded checker approval is refused', async () => {
    const { kase } = await claimedFor('50000001');
    await expect(
      asApp((tx) =>
        tx('underwriting_cases')
          .where({ id: kase.id })
          .update({ status: 'DECIDED', outcome: 'APPROVED', checker_id: w.as.SENIOR_2.userId, version: 99 }),
      ),
    ).rejects.toThrow(/recorded checker approval/);
  });

  it('the copied amount and limit cannot change once the case is queued', async () => {
    const { kase } = await claimedFor('50000001');
    for (const change of [
      { approval_limit_minor: null },
      { approval_limit_minor: '90000000' },
      { amount_minor: '1' },
    ])
      await expect(
        asApp((tx) => tx('underwriting_cases').where({ id: kase.id }).update(change)),
      ).rejects.toThrow(/fixed/);
    expect(await caseRow(kase.id)).toMatchObject({ amount_minor: '50000001', approval_limit_minor: LIMIT });
  });

  it('a negative product limit is refused', async () => {
    const app = await w.submitted();
    await expect(
      asApp((tx) =>
        tx('loan_products').where({ id: app.productId }).update({ maker_approval_limit_minor: '-1' }),
      ),
    ).rejects.toThrow(/ck_loan_products_maker_approval_limit/);
  });

  it('a case with a limit but no amount is refused', async () => {
    const app = await w.submitted();
    await expect(
      asApp((tx) =>
        tx('underwriting_cases').insert({
          organization_id: w.o.orgId,
          id: randomUUID(),
          application_id: app.id,
          product_id: app.productId,
          approval_limit_minor: LIMIT,
        }),
      ),
    ).rejects.toThrow(/ck_underwriting_cases_limit_has_amount/);
  });
});
