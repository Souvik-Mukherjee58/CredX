// SYNTHETIC data for the browser suite, made through the API of the running stack: an organization with its owner, and
// on request members of other roles, a product, a borrower, applications and queued cases.
import { expect } from '@playwright/test';
import { PASSWORD, postPolitely, unique } from './helpers.js';

/** @typedef {{ email: string, password: string, fullName: string }} Person */

export const inr = (/** @type {string} */ amountMinor) => ({ amountMinor, currency: 'INR' });

/** `request` is then signed in as the owner; a page's own `page.request` signs the page in without a log-in call. @param {import('@playwright/test').APIRequestContext} request @param {string} prefix */
export async function createWorld(request, prefix) {
  const tag = unique();
  /** @type {Person} */
  const owner = {
    email: `${prefix}-owner-${tag}@example.com`,
    password: PASSWORD,
    fullName: 'Owner Example',
  };
  const reg = await postPolitely(request, '/api/v1/auth/register-organization', {
    data: { organization: { name: `Lender ${prefix} ${tag}`, slug: `${prefix}-${tag}` }, owner },
  });
  expect(reg.status()).toBe(201);
  const auth = { Authorization: `Bearer ${(await reg.json()).data.accessToken}` };

  /** Posts as the owner. @param {string} url @param {unknown} data @param {Record<string, string>} [headers] */
  const post = async (url, data, headers = {}) => {
    const res = await request.post(`/api/v1${url}`, { data, headers: { ...auth, ...headers } });
    expect(res.ok(), `${url} ${res.status()}`).toBe(true);
    return (await res.json()).data;
  };

  /** A member who joined by invitation; `as` is the request context that is then signed in as them. @param {string} role @param {string} fullName @param {import('@playwright/test').APIRequestContext} [as] @returns {Promise<Person>} */
  const member = async (role, fullName, as = request) => {
    const person = { email: `${prefix}-${unique()}@example.com`, password: PASSWORD, fullName };
    const invitation = await post('/auth/invitations', { email: person.email, role });
    const accepted = await postPolitely(as, '/api/v1/auth/invitations/accept', {
      data: { token: invitation.acceptUrl.split('#token=')[1], fullName, password: PASSWORD },
    });
    expect(accepted.status()).toBe(201);
    return person;
  };

  const product = (over = {}) =>
    post('/loan-products', {
      code: `P${unique().toUpperCase()}`,
      name: 'Personal loan',
      minAmount: inr('1000000'),
      maxAmount: inr('100000000'),
      minTenureMonths: 6,
      maxTenureMonths: 60,
      minAnnualRate: '0.100000',
      maxAnnualRate: '0.240000',
      eligibleBorrowerTypes: ['INDIVIDUAL'],
      ...over,
    });

  const borrower = () =>
    post('/borrowers', {
      type: 'INDIVIDUAL',
      fullName: 'Asha Example',
      dateOfBirth: '1990-01-01',
      pan: 'ABCDE1234F',
      employmentType: 'SALARIED',
      declaredMonthlyIncome: inr('7500000'),
    });

  /** A draft application. @param {{ borrowerId: string, productId: string }} ids */
  const application = ({ borrowerId, productId }) =>
    post('/loan-applications', {
      borrowerId,
      productId,
      amount: inr('50000000'),
      tenureMonths: 36,
      purpose: 'Home renovation',
    });

  /** Submits an application. @param {{ id: string }} app */
  const submit = (app) => post(`/loan-applications/${app.id}/actions/submit`, {}, { 'If-Match': '"1"' });

  /** An assessed application's queued case. @returns {Promise<{ applicationId: string, referenceNo: string, caseId: string }>} */
  const queuedCase = async () => {
    const app = await application({ borrowerId: (await borrower()).id, productId: (await product()).id });
    const submitted = await submit(app);
    const assessed = await post(
      `/loan-applications/${app.id}/assessment`,
      {
        monthlyObligations: inr('1500000'),
        bureau: { historyMonths: 60, delinquencies24m: 0, utilization: '0.3000', inquiries6m: 1 },
      },
      { 'If-Match': `"${submitted.version}"` },
    );
    return { applicationId: app.id, referenceNo: app.referenceNo, caseId: assessed.case.id };
  };

  return { tag, owner, auth, post, member, product, borrower, application, submit, queuedCase };
}
