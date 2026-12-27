// The screens an underwriter works from: the case list with what a person needs to pick a case, "my cases" with correct
// pages, who decided what, and the same allowed actions wherever a case is shown (decision 61a).
import { bearer } from '../helpers/harness.js';
import { createUnderwritingWorld } from '../helpers/underwriting.js';

/** @type {Awaited<ReturnType<typeof createUnderwritingWorld>>} */
let w;
beforeAll(async () => {
  w = await createUnderwritingWorld();
});
afterAll(() => w.t.close());

/** @typedef {{ id: string, version: number, allowedActions: string[], [field: string]: unknown }} Case */

/** @param {string} path @param {{ token: string }} who */
async function get(path, who) {
  const res = await w.t.api().get(`/api/v1/underwriting/cases${path}`).set(bearer(who.token));
  if (res.status !== 200) throw new Error(`${path} ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

/** Every case of a list, page after page. @param {string} query @param {{ token: string }} who @returns {Promise<Case[]>} */
async function all(query, who) {
  const cases = [];
  let cursor = '';
  do {
    const page = await get(`?limit=1&${query}${cursor && `&cursor=${encodeURIComponent(cursor)}`}`, who);
    cases.push(...page.data);
    cursor = page.meta.nextCursor;
  } while (cursor);
  return cases;
}

/** Statements the API sends while `fn` runs. @param {() => Promise<unknown>} fn */
async function statements(fn) {
  let n = 0;
  const count = () => {
    n += 1;
  };
  w.t.stores.db.on('query', count);
  await fn();
  w.t.stores.db.off('query', count);
  return n;
}

const REFER = { decision: 'REFER_TO_CHECKER', reasonCodes: ['ABOVE_LIMIT'] };

/** @param {import('supertest').Response} res @returns {Case} */
const saved = (res) => {
  if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
};

/**
 * A case above the maker limit, referred by `first`, returned by SENIOR_2, given to UNDERWRITER_2 and referred again.
 * @param {{ token: string }} first
 */
async function referredTwice(first) {
  const { as } = w;
  const { kase } = await w.claimed(/** @type {typeof as.UNDERWRITER} */ (first), { limitMinor: '1000000' });
  const referred = saved(await w.decide(kase, first.token, REFER));
  const returned = saved(
    await w.act(`${kase.id}/checker-return`, as.SENIOR_2.token, referred.version, { reason: 'Check income' }),
  );
  const moved = saved(
    await w.act(`${kase.id}/assign`, as.SENIOR_UNDERWRITER.token, returned.version, {
      assigneeId: as.UNDERWRITER_2.userId,
    }),
  );
  return saved(await w.decide(moved, as.UNDERWRITER_2.token, REFER));
}

describe('GET /underwriting/cases', () => {
  it('names the application, its amount and the assignee, without a query per case', async () => {
    const one = await w.claimed(w.as.UNDERWRITER, { amountMinor: '40000000' });
    const query = `?status=CLAIMED&limit=1`;
    await get(query, w.as.UNDERWRITER);
    const few = await statements(() => get(query, w.as.UNDERWRITER));
    const second = await w.claimed(w.as.UNDERWRITER_2);
    await w.claimed(w.as.UNDERWRITER_2);

    let body;
    const many = await statements(async () => {
      body = await get('?status=CLAIMED&limit=100', w.as.UNDERWRITER);
    });
    expect(many).toBe(few);
    /** @type {Case[]} */
    const rows = body.data;
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.find((c) => c.id === one.kase.id)).toMatchObject({
      referenceNo: one.app.referenceNo,
      applicationAmount: { amountMinor: '40000000', currency: 'INR' },
      assigneeName: 'Member Example',
    });
    expect(rows.find((c) => c.id === second.kase.id)?.referenceNo).toBe(second.app.referenceNo);
  });

  it('names the application of a case nobody has assessed or claimed yet', async () => {
    const { app, kase } = await w.queued();
    const row = (await all('status=QUEUED', w.as.AUDITOR)).find((c) => c.id === kase.id);
    expect(row).toMatchObject({ referenceNo: app.referenceNo, assigneeName: null });
  });

  it('assignee=me gives every case of the caller, and only those, across pages', async () => {
    const mine = [
      await w.claimed(w.as.SENIOR_2),
      await w.claimed(w.as.SENIOR_2),
      await w.claimed(w.as.SENIOR_2),
    ];
    await w.claimed(w.as.UNDERWRITER);
    const rows = await all('assignee=me&status=CLAIMED', w.as.SENIOR_2);
    expect(rows.map((c) => c.id)).toEqual(mine.map((m) => m.kase.id));
    expect(await all('assignee=me&status=QUEUED', w.as.SENIOR_2)).toEqual([]);
    expect(await all('assignee=me', w.as.AUDITOR)).toEqual([]);
  });

  it('refuses any other assignee value', async () => {
    const res = await w.t
      .api()
      .get(`/api/v1/underwriting/cases?assignee=${w.as.UNDERWRITER.userId}`)
      .set(bearer(w.as.UNDERWRITER.token));
    expect(res.status).toBe(400);
  });
});

describe('who decided', () => {
  it('is named on every decision and stays named after leaving the organization', async () => {
    const { t, o } = w;
    await t.admin('users').where({ id: w.as.RISK_MANAGER.userId }).update({ full_name: 'Risk Example' });
    const referred = await referredTwice(w.as.UNDERWRITER);
    await t.admin('users').where({ id: w.as.UNDERWRITER.userId }).update({ full_name: 'Leaver Example' });
    await t
      .admin('memberships')
      .where({ organization_id: o.orgId, user_id: w.as.UNDERWRITER.userId })
      .update({ status: 'DEACTIVATED' });
    try {
      const { data } = await get(`/${referred.id}`, w.as.AUDITOR);
      expect(data.decisions.map((/** @type {{ decidedByName: string }} */ d) => d.decidedByName)).toEqual([
        'Leaver Example',
        'Member Example',
        'Member Example',
      ]);
      expect(data.assigneeName).toBe('Member Example');
    } finally {
      await t
        .admin('memberships')
        .where({ organization_id: o.orgId, user_id: w.as.UNDERWRITER.userId })
        .update({ status: 'ACTIVE' });
    }
  });
});

describe('allowed actions are the same in the list, on the page and in what the API accepts', () => {
  /** The actions of one case for one person, from the list and from the page. @param {Case} kase @param {{ token: string }} who */
  async function offered(kase, who) {
    const row = (await all('status=PENDING_APPROVAL,DECIDED', who)).find((c) => c.id === kase.id);
    const page = (await get(`/${kase.id}`, who)).data.case;
    return { list: row?.allowedActions, page: page.allowedActions };
  }

  it('an earlier maker is not offered the checker decisions, which the API refuses', async () => {
    const { SENIOR_UNDERWRITER, SENIOR_2 } = w.as;
    const kase = await referredTwice(SENIOR_UNDERWRITER);
    expect(await offered(kase, SENIOR_UNDERWRITER)).toEqual({ list: [], page: [] });
    expect((await w.act(`${kase.id}/checker-approve`, SENIOR_UNDERWRITER.token, kase.version)).status).toBe(
      422,
    );
    // The checker who returned it took no part as a maker, and may check it again.
    const both = ['checker_approve', 'checker_return'];
    expect(await offered(kase, SENIOR_2)).toEqual({ list: both, page: both });
  });

  it('above the limit an earlier maker is not offered to confirm the conditions; an outsider is', async () => {
    const { UNDERWRITER, SENIOR_UNDERWRITER, SENIOR_2 } = w.as;
    const kase = await referredTwice(UNDERWRITER);
    const approved = saved(
      await w.act(`${kase.id}/checker-approve`, SENIOR_2.token, kase.version, {
        conditions: ['Salary slip'],
      }),
    );
    expect((await offered(approved, SENIOR_2)).page).toEqual(approved.allowedActions);
    expect(await offered(approved, UNDERWRITER)).toEqual({ list: [], page: [] });
    const outsider = ['conditions_met'];
    expect(await offered(approved, SENIOR_UNDERWRITER)).toEqual({ list: outsider, page: outsider });
  });
});
