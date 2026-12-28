// Case actions that must not deadlock or be walked around: two lock orders (claim against withdraw; a deactivation releasing several cases
// against a withdrawal or an assign), ways around the copied approval limit and the checker rule by direct SQL, the
// worker role inserting a decided case, and an orphan sweep that deleted stored files when its lookup failed.
import { randomUUID } from 'node:crypto';
import { addMember, bearer, unique } from '../helpers/harness.js';
import { inOrgTx, createDb } from '../../src/platform/db.js';
import { createDocumentLifecycle } from '../../src/modules/documents/documents-lifecycle.service.js';
import { createDocumentStorage } from '../../src/modules/documents/documents.storage.js';
import { createUnderwritingWorld, SCORE } from '../helpers/underwriting.js';
import { smallPdf } from '../helpers/pdf.js';
import { lockWaiter } from '../helpers/waits.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

/** @param {(tx: import('knex').Knex.Transaction) => Promise<unknown>} fn */
const asApp = (fn) => inOrgTx(w.t.stores.db, w.o.orgId, fn);

/** @param {{ id: string }} app */
async function withdraw(app) {
  const current = await w.t.api().get(`/api/v1/loan-applications/${app.id}`).set(bearer(w.o.token));
  return w.t
    .api()
    .post(`/api/v1/loan-applications/${app.id}/actions/withdraw`)
    .set(bearer(w.o.token))
    .set('If-Match', `"${current.body.data.version}"`)
    .send({ reason: 'Borrower withdrew' });
}

describe('claim racing withdraw takes the locks in one order', () => {
  it('never deadlocks (no 500); a withdrawn application leaves its case closed', async () => {
    for (let i = 0; i < 8; i += 1) {
      const { app, kase } = await w.queued();
      const [c, wd] = await Promise.all([w.claim(kase), withdraw(app)]);
      expect(wd.status).toBe(200);
      expect([200, 409]).toContain(c.status);
      expect(await w.t.admin('underwriting_cases').where({ id: kase.id }).first('status')).toEqual({
        status: 'CLOSED',
      });
    }
  });
});

describe('an assessment', () => {
  it.each([
    ['borrowers', 'borrowers', 'borrowerId', { fullName: 'Asha Renamed' }],
    ['loan-products', 'loan_products', 'productId', { name: 'Renamed' }],
  ])('and a change under /%s of what it is about both succeed', async (path, table, id, change) => {
    const app = await w.submitted();
    const { version } = await w.t.admin(table).where({ id: app[id] }).first('version');
    // Both queue behind another audited change, the assessment first. It has yet to update its application again, which
    // share-locks the keys of the borrower and of the product once more.
    const hold = await w.t.admin.transaction();
    await hold('audit_chain_heads').where({ chain_key: w.o.orgId }).forUpdate();
    const assessment = w.t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/assessment`)
      .set({ ...bearer(w.as.CREDIT_ANALYST.token), 'If-Match': `"${app.version}"` })
      .send(SCORE)
      .then((r) => r);
    await lockWaiter(w.t.admin, ['transactionid', 'tuple']);
    const save = w.t
      .api()
      .patch(`/api/v1/${path}/${app[id]}`)
      .set({ ...bearer(w.o.token), 'If-Match': `"${version}"` })
      .send(change)
      .then((r) => r);
    await lockWaiter(w.t.admin, ['transactionid', 'tuple'], 2);
    await hold.commit();
    expect([(await assessment).status, (await save).status]).toEqual([201, 200]);
  });
});

describe('a deactivation releasing several cases', () => {
  it('of a member with an open invitation waits for a withdrawal under way, and both succeed', async () => {
    const leaver = await addMember(w.t.api(), w.o.token, 'ORG_OWNER');
    await w.t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(leaver.token))
      .send({ email: `x-${unique()}@example.com`, role: 'AUDITOR' })
      .expect(201);
    const { app } = await w.claimed(leaver);
    // The withdrawal has locked its application and waits to write its history, before its audit event.
    const hold = await w.t.admin.transaction();
    await hold.raw('LOCK TABLE application_state_history IN SHARE MODE');
    const withdrawal = withdraw(app);
    await lockWaiter(w.t.admin, ['relation']);
    const removal = w.t
      .api()
      .post(`/api/v1/users/${leaver.userId}/deactivate`)
      .set({ ...bearer(w.o.token), 'If-Match': '"1"' })
      .send({})
      .then((r) => r);
    await lockWaiter(w.t.admin, ['transactionid', 'tuple']);
    await hold.commit();
    expect([(await withdrawal).status, (await removal).status]).toEqual([200, 200]);
  });

  it('racing a withdrawal and an assign of its cases never deadlocks', async () => {
    for (let i = 0; i < 5; i += 1) {
      const leaver = await addMember(w.t.api(), w.o.token, 'UNDERWRITER');
      const a = await w.claimed(leaver);
      const b = await w.claimed(leaver);
      const c = await w.claimed(leaver);
      const version = (
        await w.t
          .admin('memberships')
          .where({ organization_id: w.o.orgId, user_id: leaver.userId })
          .first('version')
      ).version;
      const [d, wd, as] = await Promise.all([
        w.t
          .api()
          .post(`/api/v1/users/${leaver.userId}/deactivate`)
          .set(bearer(w.o.token))
          .set('If-Match', `"${version}"`)
          .send({}),
        withdraw(b.app),
        w.act(`${c.kase.id}/assign`, w.as.SENIOR_UNDERWRITER.token, c.kase.version, {
          assigneeId: w.as.UNDERWRITER_2.userId,
        }),
      ]);
      expect(d.status).toBe(200);
      expect(wd.status).toBe(200);
      expect([200, 409]).toContain(as.status);
      const rows = await w.t
        .admin('underwriting_cases')
        .whereIn('id', [a.kase.id, b.kase.id, c.kase.id])
        .select('id', 'status', 'assignee_id');
      expect(rows.filter((r) => r.status === 'CLAIMED' && r.assignee_id === leaver.userId)).toEqual([]);
    }
  });
});

describe('the copied limit and the checker rule hold against direct SQL', () => {
  it('a case never goes back to NEW, so its copy cannot be emptied there', async () => {
    const { kase } = await w.claimed(w.as.UNDERWRITER, { amountMinor: '60000000', limitMinor: '50000000' });
    await expect(
      asApp((tx) =>
        tx('underwriting_cases').where({ id: kase.id }).update({ status: 'NEW', assignee_id: null }),
      ),
    ).rejects.toThrow(/cannot move from CLAIMED to NEW/); // the transition table (000007) refuses it first
  });

  it('a case starts as NEW, and leaves NEW only with its application amount and its product limit copied', async () => {
    const app = await w.submitted({ limitMinor: '50000000' });
    const base = { organization_id: w.o.orgId, application_id: app.id, product_id: app.productId };
    await expect(
      asApp((tx) =>
        tx('underwriting_cases').insert({
          ...base,
          id: randomUUID(),
          status: 'DECIDED',
          outcome: 'APPROVED',
        }),
      ),
    ).rejects.toThrow(/starts as NEW/);
    const id = randomUUID();
    await asApp((tx) => tx('underwriting_cases').insert({ ...base, id }));
    for (const copy of [
      {},
      { amount_minor: '50000000', currency: 'INR' },
      { amount_minor: '1', currency: 'INR', approval_limit_minor: '50000000' },
    ])
      await expect(
        asApp((tx) =>
          tx('underwriting_cases')
            .where({ id })
            .update({ status: 'QUEUED', ...copy }),
        ),
      ).rejects.toThrow(/amount and product limit copied/);
  });

  it('a checker decision needs a case its maker referred; above the limit an approval comes only from a referral', async () => {
    const { kase } = await w.claimed(w.as.UNDERWRITER, { amountMinor: '60000000', limitMinor: '50000000' });
    const forged = {
      organization_id: w.o.orgId,
      id: randomUUID(),
      case_id: kase.id,
      application_id: kase.applicationId,
      kind: 'CHECKER_APPROVE',
      decided_by: w.as.SENIOR_2.userId,
      maker_id: w.as.UNDERWRITER.userId,
      reason_codes: ['CHECKER_APPROVED'],
      case_version: 99,
    };
    await expect(asApp((tx) => tx('underwriting_decisions').insert(forged))).rejects.toThrow(
      /referred by its maker/,
    );
    // Even with the decision row slipped in (as the owner, triggers disabled), the case cannot jump to an approval.
    await w.t.admin.raw('ALTER TABLE underwriting_decisions DISABLE TRIGGER USER');
    try {
      await w.t.admin('underwriting_decisions').insert(forged);
    } finally {
      await w.t.admin.raw('ALTER TABLE underwriting_decisions ENABLE TRIGGER USER');
    }
    await expect(
      asApp((tx) =>
        tx('underwriting_cases')
          .where({ id: kase.id })
          .update({ status: 'DECIDED', outcome: 'APPROVED', checker_id: w.as.SENIOR_2.userId }),
      ),
    ).rejects.toThrow(/checker approval of a referral/);
  });
});

describe('the worker role inserts only a NEW case', () => {
  it('cannot write a status, an outcome or a limit', async () => {
    const app = await w.submitted();
    await expect(
      inOrgTx(w.t.workerDb, w.o.orgId, (tx) =>
        tx('underwriting_cases').insert({
          organization_id: w.o.orgId,
          id: randomUUID(),
          application_id: app.id,
          product_id: app.productId,
          status: 'DECIDED',
          outcome: 'APPROVED',
        }),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('the orphan sweep never deletes a file it could not check', () => {
  it('a failed lookup stops the sweep and the stored document stays readable', async () => {
    const borrowers = await w.t.api().get('/api/v1/borrowers?limit=1').set(bearer(w.o.token));
    const borrowerId = borrowers.body.data[0].id;
    const pdf = smallPdf(randomUUID());
    const up = await w.t
      .api()
      .post(`/api/v1/borrowers/${borrowerId}/documents`)
      .set(bearer(w.o.token))
      .attach('file', pdf, 'statement.pdf');
    expect(up.status).toBe(201);
    const broken = createDb('postgres://credx_worker:wrong@127.0.0.1:1/nowhere', 1);
    try {
      const lifecycle = createDocumentLifecycle({
        db: broken,
        storage: createDocumentStorage(w.t.stores.mongo),
      });
      await expect(
        lifecycle.sweepOrphans({ now: new Date(Date.now() + 86_400_000), minAgeMs: 0 }),
      ).rejects.toThrow(/ECONNREFUSED/);
    } finally {
      await broken.destroy();
    }
    const content = await w.t
      .api()
      .get(`/api/v1/documents/${up.body.data.id}/content`)
      .set(bearer(w.o.token));
    expect(content.status).toBe(200);
  });
});
