// Shared world for the underwriting suites (SDE-3 hardening, task 4): one organization with every underwriting role, and
// helpers that drive an application from submission to a decided case through the API.
import { createTestApp, registerOrg, bearer, seedLending, createApplication, addMember } from './harness.js';

export const SCORE = {
  monthlyObligations: { amountMinor: '1500000', currency: 'INR' },
  bureau: { historyMonths: 60, delinquencies24m: 0, utilization: '0.3000', inquiries6m: 1 },
};

/** @typedef {Awaited<ReturnType<typeof addMember>>} Member */

let seq = Math.floor(Math.random() * 17_000);
/** A PAN unique within the test organization: UW, three letters and four digits from a counter, then Z. */
function nextPan() {
  seq += 1;
  const letter = (/** @type {number} */ n) => String.fromCharCode(65 + (Math.floor(n) % 26));
  return `UW${letter(seq / 676)}${letter(seq / 26)}${letter(seq)}${String(seq % 10_000).padStart(4, '0')}Z`;
}

/** Creates the app, the organization and its members; returns the helpers. Call in beforeAll. */
export async function createUnderwritingWorld() {
  const t = await createTestApp();
  const o = await registerOrg(t.api());
  /** @type {Record<string, Member>} */
  const as = {};
  for (const role of ['CREDIT_ANALYST', 'UNDERWRITER', 'SENIOR_UNDERWRITER', 'AUDITOR', 'RISK_MANAGER'])
    as[role] = await addMember(t.api(), o.token, role);
  as.UNDERWRITER_2 = await addMember(t.api(), o.token, 'UNDERWRITER');
  as.SENIOR_2 = await addMember(t.api(), o.token, 'SENIOR_UNDERWRITER');

  /**
   * A submitted application of a fresh borrower, on a fresh product with an optional maker approval limit.
   * @param {{ amountMinor?: string, limitMinor?: string | null }} [opts]
   */
  async function submitted(opts = {}) {
    const seed = await seedLending(t.api(), o.token, nextPan());
    if (opts.limitMinor !== undefined) await setLimit(seed.product, opts.limitMinor);
    const app = await createApplication(t.api(), o.token, seed, opts.amountMinor);
    const res = await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
      .set(bearer(o.token))
      .set('If-Match', '"1"')
      .send({});
    if (res.status !== 200) throw new Error(`submit ${res.status}`);
    return res.body.data;
  }

  /**
   * Sets a product's maker approval limit (null removes it). @param {{ id: string }} product
   * @param {string | null} limitMinor
   */
  async function setLimit(product, limitMinor) {
    const current = await t.admin('loan_products').where({ id: product.id }).first('version');
    const res = await t
      .api()
      .patch(`/api/v1/loan-products/${product.id}`)
      .set(bearer(o.token))
      .set('If-Match', `"${current.version}"`)
      .send({
        makerApprovalLimit: limitMinor === null ? null : { amountMinor: limitMinor, currency: 'INR' },
      });
    if (res.status !== 200) throw new Error(`limit ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.data;
  }

  /** Runs the assessment (the credit analyst by default). @param {{ id: string, version: number }} app */
  const assess = (app, token = as.CREDIT_ANALYST.token) =>
    t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/assessment`)
      .set(bearer(token))
      .set('If-Match', `"${app.version}"`)
      .send(SCORE);

  /** A case ready in the queue. @param {Parameters<typeof submitted>[0]} [opts] */
  async function queued(opts) {
    const app = await submitted(opts);
    const res = await assess(app);
    if (res.status !== 201) throw new Error(`assess ${res.status} ${JSON.stringify(res.body)}`);
    return { app, kase: res.body.data.case };
  }

  /** @param {string} path @param {string} token @param {number} version @param {unknown} [body] */
  const act = (path, token, version, body = {}) =>
    t
      .api()
      .post(`/api/v1/underwriting/cases/${path}`)
      .set(bearer(token))
      .set('If-Match', `"${version}"`)
      .send(body);

  /** @param {{ id: string, version: number }} kase @param {string} [token] */
  const claim = (kase, token = as.UNDERWRITER.token) => act(`${kase.id}/claim`, token, kase.version);

  /** @param {{ id: string, version: number }} kase @param {string} token @param {Record<string, unknown>} body */
  const decide = (kase, token, body) => act(`${kase.id}/decisions`, token, kase.version, body);

  /** A case claimed by `who`. @param {Parameters<typeof submitted>[0]} [opts] */
  async function claimed(who = as.UNDERWRITER, opts = undefined) {
    const { app, kase } = await queued(opts);
    const res = await claim(kase, who.token);
    if (res.status !== 200) throw new Error(`claim ${res.status}`);
    return { app, kase: res.body.data };
  }

  /** @param {string} id */
  const appStatus = async (id) => (await t.admin('loan_applications').where({ id }).first('status')).status;

  return { t, o, as, submitted, setLimit, assess, queued, act, claim, decide, claimed, appStatus };
}
