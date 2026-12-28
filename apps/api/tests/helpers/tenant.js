// One record of every kind that a route takes the id of, for the suites that sweep the route table.
import { addMember, bearer, createApplication, inr, seedLending } from './harness.js';
import { smallPdf } from './pdf.js';

const SCORE_BODY = {
  monthlyObligations: inr('100000'),
  bureau: { historyMonths: 12, delinquencies24m: 0, utilization: '0.1000', inquiries6m: 0 },
};

/** @type {Record<string, unknown>} */
const EXACT_BODIES = {
  '/loan-applications/{id}/scores': SCORE_BODY,
  '/loan-applications/{id}/assessment': SCORE_BODY,
  '/underwriting/cases/{id}/decisions': { decision: 'APPROVE', reasonCodes: ['TEST_CODE'] },
  '/underwriting/cases/{id}/checker-return': { reason: 'test' },
  '/underwriting/cases/{id}/assign': { assigneeId: null },
  '/underwriting/cases/{id}/conditions-met': { reason: 'test' },
};

/** Minimal valid-looking bodies so a 404 is not masked by a 400. @param {string} path */
export function bodyFor(path) {
  if (path.startsWith('/users/{id}/role')) return { role: 'AUDITOR' };
  if (path.startsWith('/borrowers/{id}/documents')) return {};
  if (path.startsWith('/borrowers/{id}')) return { fullName: 'Y Example' };
  if (path.startsWith('/loan-products/{id}')) return { name: 'Y' };
  if (path.includes('/actions/')) return { reason: 'test' };
  if (path in EXACT_BODIES) return EXACT_BODIES[path];
  if (path.startsWith('/loan-applications/{id}')) return { purpose: 'y' };
  return {};
}

/** @typedef {Record<string, string>} Ids by the first part of the path */

/** The id a path is about. @param {string} path @param {Ids} ids */
export const idFor = (path, ids) => ids[path.split('/')[1]];

/**
 * @param {ReturnType<Awaited<ReturnType<typeof import('./harness.js').createTestApp>>['api']>} api
 * @param {string} token the owner's
 * @returns {Promise<Ids>}
 */
export async function seedIds(api, token) {
  const seed = await seedLending(api, token);
  const app = await createApplication(api, token, seed);
  const doc = await api
    .post(`/api/v1/borrowers/${seed.borrower.id}/documents`)
    .set(bearer(token))
    .attach('file', smallPdf('tenant A'), 'a.pdf');
  const member = await addMember(api, token, 'CREDIT_ANALYST');
  // A second application, submitted and assessed, so there is an underwriting case.
  const assessed = await createApplication(api, token, seed, '20000000');
  const act = (/** @type {string} */ path, /** @type {string} */ version, /** @type {object} */ body) =>
    api
      .post(`/api/v1/loan-applications/${assessed.id}/${path}`)
      .set(bearer(token))
      .set('If-Match', version)
      .send(body);
  await act('actions/submit', '"1"', {});
  const assessment = await act('assessment', '"2"', SCORE_BODY);
  return {
    borrowers: seed.borrower.id,
    'loan-products': seed.product.id,
    'loan-applications': app.id,
    documents: doc.body.data.id,
    users: member.userId,
    underwriting: assessment.body.data.case.id,
  };
}
