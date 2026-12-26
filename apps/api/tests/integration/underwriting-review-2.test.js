// Review round 2 of the finish run: the approval itself (the application row) now answers to the case's decision in the
// database, an application's terms are fixed after submission, a case moves only along its real transitions, two
// more deadlocks are closed (assessment against a product update; a withdrawal against deactivating its author),
// assign refuses the current assignee, and the orphan sweep is not stalled by one malformed file.
import { randomUUID } from 'node:crypto';
import { addMember, bearer } from '../helpers/harness.js';
import { inOrgTx } from '../../src/platform/db.js';
import { createDocumentLifecycle } from '../../src/modules/documents/documents-lifecycle.service.js';
import { createDocumentStorage } from '../../src/modules/documents/documents.storage.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

/** @param {(tx: import('knex').Knex.Transaction) => Promise<unknown>} fn */
const asApp = (fn) => inOrgTx(w.t.stores.db, w.o.orgId, fn);

describe('finding 1: the application approval answers to the case', () => {
  it('an application cannot be approved by SQL while its case is undecided, above the limit or not', async () => {
    for (const opts of [{ amountMinor: '60000000', limitMinor: '50000000' }, {}]) {
      const { app } = await w.claimed(w.as.UNDERWRITER, opts);
      for (const status of ['APPROVED', 'CONDITIONALLY_APPROVED'])
        await expect(
          asApp((tx) =>
            tx('loan_applications').where({ id: app.id }).update({ status, decided_at: new Date() }),
          ),
        ).rejects.toThrow(/matching case decision/);
      expect(await w.appStatus(app.id)).toBe('IN_UNDERWRITING');
    }
  });

  it('a submitted application’s amount, currency, product and tenure are fixed', async () => {
    const app = await w.submitted();
    for (const change of [{ amount_minor: '1000000' }, { currency: 'USD' }, { tenure_months: 12 }])
      await expect(
        asApp((tx) => tx('loan_applications').where({ id: app.id }).update(change)),
      ).rejects.toThrow(/fixed once submitted/);
  });

  it('the API paths still approve: maker, checker, conditional and conditions met', async () => {
    const { app, kase } = await w.claimed();
    expect(
      (await w.decide(kase, w.as.UNDERWRITER.token, { decision: 'APPROVE', reasonCodes: ['OK_CODE'] }))
        .status,
    ).toBe(200);
    expect(await w.appStatus(app.id)).toBe('APPROVED');
    const c = await w.claimed();
    const cond = await w.decide(c.kase, w.as.UNDERWRITER.token, {
      decision: 'APPROVE_WITH_CONDITIONS',
      reasonCodes: ['OK_CODE'],
      conditions: ['Salary slip'],
    });
    const met = await w.act(`${c.kase.id}/conditions-met`, w.as.UNDERWRITER.token, cond.body.data.version, {
      reason: 'Seen',
    });
    expect([met.status, await w.appStatus(c.app.id)]).toEqual([200, 'APPROVED']);
  });
});

describe('finding 2: a case moves only along its transitions', () => {
  it('a closed or decided case never reopens, and no status is skipped', async () => {
    const app = await w.submitted();
    const id = randomUUID();
    await asApp((tx) =>
      tx('underwriting_cases').insert({
        organization_id: w.o.orgId,
        id,
        application_id: app.id,
        product_id: app.productId,
      }),
    );
    await asApp((tx) =>
      tx('underwriting_cases').where({ id }).update({ status: 'CLOSED', outcome: 'WITHDRAWN' }),
    );
    await expect(
      asApp((tx) => tx('underwriting_cases').where({ id }).update({ status: 'QUEUED', outcome: null })),
    ).rejects.toThrow(/cannot move from CLOSED to QUEUED/);
    const { kase } = await w.queued();
    await expect(
      asApp((tx) =>
        tx('underwriting_cases').where({ id: kase.id }).update({ status: 'DECIDED', outcome: 'REJECTED' }),
      ),
    ).rejects.toThrow(/cannot move from QUEUED to DECIDED/);
  });
});

describe('finding 4: assessment against a product limit change', () => {
  it('never deadlocks', async () => {
    for (let i = 0; i < 6; i += 1) {
      const app = await w.submitted({ limitMinor: '50000000' });
      const version = (await w.t.admin('loan_products').where({ id: app.productId }).first('version'))
        .version;
      const [a, p] = await Promise.all([
        w.assess(app),
        w.t
          .api()
          .patch(`/api/v1/loan-products/${app.productId}`)
          .set(bearer(w.o.token))
          .set('If-Match', `"${version}"`)
          .send({ makerApprovalLimit: { amountMinor: '70000000', currency: 'INR' } }),
      ]);
      expect([a.status, p.status]).toEqual([201, 200]);
    }
  });
});

describe('finding 5: a withdrawal by someone being deactivated', () => {
  it('never deadlocks', async () => {
    for (let i = 0; i < 4; i += 1) {
      const owner2 = await addMember(w.t.api(), w.o.token, 'ORG_OWNER');
      const { app } = await w.claimed(owner2);
      const current = await w.t.api().get(`/api/v1/loan-applications/${app.id}`).set(bearer(owner2.token));
      const version = (
        await w.t
          .admin('memberships')
          .where({ organization_id: w.o.orgId, user_id: owner2.userId })
          .first('version')
      ).version;
      const [wd, d] = await Promise.all([
        w.t
          .api()
          .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
          .set(bearer(owner2.token))
          .set('If-Match', `"${current.body.data.version}"`)
          .send({ reason: 'Borrower withdrew' }),
        w.t
          .api()
          .post(`/api/v1/users/${owner2.userId}/deactivate`)
          .set(bearer(w.o.token))
          .set('If-Match', `"${version}"`)
          .send({}),
      ]);
      expect(d.status).toBe(200);
      expect([200, 401]).toContain(wd.status);
    }
  });
});

describe('finding 7: assign moves a case to another member', () => {
  it('refuses the current assignee (422)', async () => {
    const { kase } = await w.claimed();
    const res = await w.act(`${kase.id}/assign`, w.as.SENIOR_UNDERWRITER.token, kase.version, {
      assigneeId: w.as.UNDERWRITER.userId,
    });
    expect([res.status, res.body.error.code]).toEqual([422, 'BUSINESS_RULE_VIOLATION']);
  });
});

describe('finding 9: a malformed file does not stall the orphan sweep', () => {
  it('a file whose metadata names no valid tenant is an orphan, and the sweep carries on', async () => {
    const storage = createDocumentStorage(w.t.stores.mongo);
    const id = await storage.store(Buffer.from('stray'), 'stray.bin', {
      organizationId: 'not-a-uuid',
      documentId: 'x',
    });
    const lifecycle = createDocumentLifecycle({ db: w.t.workerDb, storage });
    let after = null;
    do {
      const r = await lifecycle.sweepOrphans({ now: new Date(Date.now() + 86_400_000), minAgeMs: 0, after });
      after = r.after;
    } while (after);
    const left = await w.t.stores.mongo.collection('documents.files').findOne({ _id: id });
    expect(left).toBeNull();
  });
});
