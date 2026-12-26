// Review round 3 of the finish run: the approval check could be walked around through DRAFT, an INSERT or a re-pointed
// case; the borrower could change after submission; deactivating an owner could deadlock; a deactivated member could
// still submit; and a returned case could be approved below the limit without a recorded checker decision.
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

/** @param {(tx: import('knex').Knex.Transaction) => Promise<unknown>} fn */
const asApp = (fn) => inOrgTx(w.t.stores.db, w.o.orgId, fn);

/** @param {string} userId */
const versionOf = async (userId) =>
  (await w.t.admin('memberships').where({ organization_id: w.o.orgId, user_id: userId }).first('version'))
    .version;

describe('finding 1: an approval needs the case that decided it', () => {
  it('an application never goes back to DRAFT, so its terms stay fixed', async () => {
    const { app, kase } = await w.claimed();
    await w.decide(kase, w.as.UNDERWRITER.token, { decision: 'APPROVE', reasonCodes: ['OK_CODE'] });
    await expect(
      asApp((tx) => tx('loan_applications').where({ id: app.id }).update({ status: 'DRAFT' })),
    ).rejects.toThrow(/never goes back to DRAFT/);
  });

  it('an application is inserted as DRAFT only', async () => {
    const draft = await w.t.admin('loan_applications').where({ organization_id: w.o.orgId }).first();
    await expect(
      asApp((tx) =>
        tx('loan_applications').insert({
          ...draft,
          id: randomUUID(),
          reference_no: `APP-X-${randomUUID().slice(0, 6)}`,
          status: 'APPROVED',
          submitted_at: new Date(),
          decided_at: new Date(),
        }),
      ),
    ).rejects.toThrow(/starts as DRAFT/);
  });

  it('a decided case cannot be pointed at another application or product', async () => {
    const { kase } = await w.claimed();
    const decided = await w.decide(kase, w.as.UNDERWRITER.token, {
      decision: 'APPROVE',
      reasonCodes: ['OK_CODE'],
    });
    const other = await w.submitted();
    for (const change of [{ application_id: other.id }, { product_id: other.productId }])
      await expect(
        asApp((tx) => tx('underwriting_cases').where({ id: decided.body.data.id }).update(change)),
      ).rejects.toThrow(/belongs to its application/);
  });

  it('a submitted application’s borrower is fixed', async () => {
    const app = await w.submitted();
    const other = await w.submitted();
    await expect(
      asApp((tx) => tx('loan_applications').where({ id: app.id }).update({ borrower_id: other.borrowerId })),
    ).rejects.toThrow(/fixed once submitted/);
  });
});

describe('finding 3: deactivating owners', () => {
  it('two owners deactivated at once, and an owner deactivated while another owner returns their referral: no deadlock', async () => {
    for (let i = 0; i < 4; i += 1) {
      const a = await addMember(w.t.api(), w.o.token, 'ORG_OWNER');
      const b = await addMember(w.t.api(), w.o.token, 'ORG_OWNER');
      const both = await Promise.all(
        [a, b].map(async (m) =>
          w.t
            .api()
            .post(`/api/v1/users/${m.userId}/deactivate`)
            .set(bearer(w.o.token))
            .set('If-Match', `"${await versionOf(m.userId)}"`)
            .send({}),
        ),
      );
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      const maker = await addMember(w.t.api(), w.o.token, 'ORG_OWNER');
      const checker = await addMember(w.t.api(), w.o.token, 'ORG_OWNER');
      const { kase } = await w.claimed(maker);
      const referred = await w.decide(kase, maker.token, {
        decision: 'REFER_TO_CHECKER',
        reasonCodes: ['ABOVE_LIMIT'],
      });
      const [ret, d] = await Promise.all([
        w.act(`${kase.id}/checker-return`, checker.token, referred.body.data.version, {
          reason: 'Verify employer',
        }),
        w.t
          .api()
          .post(`/api/v1/users/${maker.userId}/deactivate`)
          .set(bearer(w.o.token))
          .set('If-Match', `"${await versionOf(maker.userId)}"`)
          .send({}),
      ]);
      expect([ret.status, d.status]).toEqual([200, 200]);
    }
  });
});

describe('finding 4: a deactivated member cannot act through a stale token', () => {
  it('the transition re-checks the membership inside its transaction', async () => {
    const analyst = await addMember(w.t.api(), w.o.token, 'CREDIT_ANALYST');
    const app = await w.t
      .admin('loan_applications')
      .where({ organization_id: w.o.orgId, status: 'DRAFT' })
      .first();
    const d = await w.t
      .api()
      .post(`/api/v1/users/${analyst.userId}/deactivate`)
      .set(bearer(w.o.token))
      .set('If-Match', `"${await versionOf(analyst.userId)}"`)
      .send({});
    expect(d.status).toBe(200);
    // The request's access check ran before the deactivation committed: the service is called as that request would.
    const { runWithContext } = await import('../../src/platform/context.js');
    await expect(
      runWithContext({ requestId: randomUUID(), orgId: w.o.orgId }, () =>
        w.t.modules.services.applications.act(
          { id: app?.id ?? randomUUID(), action: 'withdraw', version: app?.version ?? 1, reason: 'x' },
          { userId: analyst.userId, permissions: ['applications:submit'] },
        ),
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

describe('finding 6: a referred case is approved only by its checker’s recorded decision, at any amount', () => {
  it('a returned case below the limit cannot be set APPROVED with some checker id', async () => {
    const { kase } = await w.claimed();
    const referred = await w.decide(kase, w.as.UNDERWRITER.token, {
      decision: 'REFER_TO_CHECKER',
      reasonCodes: ['ABOVE_LIMIT'],
    });
    const back = await w.act(`${kase.id}/checker-return`, w.as.SENIOR_2.token, referred.body.data.version, {
      reason: 'x',
    });
    expect(back.body.data.status).toBe('CLAIMED');
    await expect(
      asApp((tx) =>
        tx('underwriting_cases')
          .where({ id: kase.id })
          .update({ status: 'DECIDED', outcome: 'APPROVED', checker_id: w.as.SENIOR_UNDERWRITER.userId }),
      ),
    ).rejects.toThrow(/referred case is approved only/);
  });
});
