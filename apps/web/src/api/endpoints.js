// One function per API operation used by the web app. Bodies are built and validated by src/forms; the answers are the
// response types of the contracts package.
import { api, apiFile } from './client.js';
import { withTabLock } from './tab-lock.js';

/** @typedef {import('@credx/contracts/responses').Session} Session */
/** @typedef {import('@credx/contracts/responses').Borrower} Borrower */
/** @typedef {import('@credx/contracts/responses').StoredDocument} StoredDocument */
/** @typedef {import('@credx/contracts/responses').LoanApplication} LoanApplication */
/** @typedef {import('@credx/contracts/responses').HistoryEntry} HistoryEntry */
/** @typedef {import('@credx/contracts/responses').LoanProduct} LoanProduct */
/** @typedef {import('@credx/contracts/responses').UnderwritingCase} UnderwritingCase */
/** @typedef {import('@credx/contracts/responses').Member} Member */
/** @template T @typedef {import('@credx/contracts/responses').One<T>} One */
/** @template T @typedef {import('@credx/contracts/responses').Page<T>} Page */

/** @param {Record<string, string | number | undefined>} params */
export function query(params) {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : '';
}

/** A call that starts a session, and so replaces the cookie of every tab. @param {string} path @param {unknown} body @returns {Promise<One<Session>>} */
const signIn = (path, body) => withTabLock(() => api(path, { method: 'POST', body }));

export const auth = {
  /** @param {unknown} body @returns {Promise<One<Session>>} */
  register: (body) => signIn('/auth/register-organization', body),
  /** @param {unknown} body @returns {Promise<One<Session>>} */
  login: (body) => signIn('/auth/login', body),
  /** @param {unknown} body @returns {Promise<One<Session>>} */
  accept: (body) => signIn('/auth/invitations/accept', body),
  /** @param {unknown} body @returns {Promise<null>} */
  changePassword: (body) => api('/auth/password', { method: 'POST', body, usesCookie: true }),
  /** @param {unknown} body @returns {Promise<null>} */
  resetPassword: (body) => api('/auth/password-reset/confirm', { method: 'POST', body }),
};

export const borrowers = {
  /** @param {{ q?: string, limit?: number, cursor?: string }} p @returns {Promise<Page<Borrower>>} */
  list: (p) => api(`/borrowers${query({ ...p, q: p.q?.trim() })}`),
  /** @param {unknown} body @returns {Promise<One<Borrower[]>>} */
  search: (body) => api('/borrowers/search', { method: 'POST', body }),
  /** @param {unknown} body @returns {Promise<One<Borrower>>} */
  create: (body) => api('/borrowers', { method: 'POST', body, idempotent: true }),
  /** @param {string} id @param {boolean} unmask @returns {Promise<One<Borrower>>} */
  get: (id, unmask) => api(`/borrowers/${id}${unmask ? '?unmask=true' : ''}`),
  /** @param {string} id @param {number} version @param {unknown} body @returns {Promise<One<Borrower>>} */
  update: (id, version, body) => api(`/borrowers/${id}`, { method: 'PATCH', ifMatch: version, body }),
  /** @param {string} id @param {number} version @returns {Promise<null>} */
  remove: (id, version) => api(`/borrowers/${id}`, { method: 'DELETE', ifMatch: version }),
  /** @param {string} id @param {{ cursor?: string }} [p] @returns {Promise<Page<StoredDocument>>} */
  documents: (id, p = {}) => api(`/borrowers/${id}/documents${query(p)}`),
  /** @param {string} id @param {FormData} form @returns {Promise<One<StoredDocument>>} */
  upload: (id, form) => api(`/borrowers/${id}/documents`, { method: 'POST', form }),
};

export const documents = {
  /** @param {string} id */
  content: (id) => apiFile(`/documents/${id}/content`),
};

export const applications = {
  /**
   * @param {{ status?: string, borrowerId?: string, limit?: number, cursor?: string }} p
   * @returns {Promise<Page<LoanApplication>>}
   */
  list: (p) => api(`/loan-applications${query(p)}`),
  /** @param {unknown} body @returns {Promise<One<LoanApplication>>} */
  create: (body) => api('/loan-applications', { method: 'POST', body, idempotent: true }),
  /** @param {string} id @returns {Promise<One<LoanApplication>>} */
  get: (id) => api(`/loan-applications/${id}`),
  /** @param {string} id @param {{ cursor?: string }} [p] @returns {Promise<Page<HistoryEntry>>} */
  history: (id, p = {}) => api(`/loan-applications/${id}/history${query(p)}`),
  /** @param {string} id @param {number} version @param {unknown} body @returns {Promise<One<LoanApplication>>} */
  update: (id, version, body) => api(`/loan-applications/${id}`, { method: 'PATCH', ifMatch: version, body }),
  /**
   * @param {string} id @param {{ verb: 'submit' | 'withdraw', version: number, body: unknown }} a
   * @returns {Promise<One<LoanApplication>>}
   */
  act: (id, a) =>
    api(`/loan-applications/${id}/actions/${a.verb}`, {
      method: 'POST',
      ifMatch: a.version,
      body: a.body,
      idempotent: true,
    }),
  /**
   * @param {string} id @param {number} version @param {unknown} body
   * @returns {Promise<One<import('@credx/contracts/responses').Assessment>>}
   */
  assess: (id, version, body) =>
    api(`/loan-applications/${id}/assessment`, { method: 'POST', ifMatch: version, body, idempotent: true }),
};

/**
 * One action on a case: its version goes as If-Match, and a retry is applied once.
 * @param {string} id @param {string} action @param {number} version @param {unknown} [body]
 * @returns {Promise<One<UnderwritingCase>>}
 */
const actOnCase = (id, action, version, body) =>
  api(`/underwriting/cases/${id}/${action}`, { method: 'POST', ifMatch: version, body, idempotent: true });

export const underwriting = {
  /** @param {{ status?: string, assignee?: string, cursor?: string, limit?: number }} p @returns {Promise<Page<import('@credx/contracts/responses').ListedCase>>} */
  list: (p) => api(`/underwriting/cases${query(p)}`),
  /** @param {string} id @returns {Promise<One<import('@credx/contracts/responses').UnderwritingCaseDetail>>} */
  get: (id) => api(`/underwriting/cases/${id}`),
  /** @param {{ cursor?: string }} [p] @returns {Promise<Page<import('@credx/contracts/responses').Assignee>>} */
  assignees: (p = {}) => api(`/underwriting/assignees${query(p)}`),
  /** @param {string} id @param {number} version */
  claim: (id, version) => actOnCase(id, 'claim', version),
  /** @param {string} id @param {number} version @param {string | null} assigneeId */
  assign: (id, version, assigneeId) => actOnCase(id, 'assign', version, { assigneeId }),
  /** @param {string} id @param {number} version @param {unknown} body */
  decide: (id, version, body) => actOnCase(id, 'decisions', version, body),
  /** @param {string} id @param {number} version @param {unknown} [body] */
  checkerApprove: (id, version, body = {}) => actOnCase(id, 'checker-approve', version, body),
  /** @param {string} id @param {number} version @param {unknown} body */
  conditionsMet: (id, version, body) => actOnCase(id, 'conditions-met', version, body),
  /** @param {string} id @param {number} version @param {unknown} body */
  checkerReturn: (id, version, body) => actOnCase(id, 'checker-return', version, body),
};

export const products = {
  /** @param {{ status?: string, limit?: number, cursor?: string }} p @returns {Promise<Page<LoanProduct>>} */
  list: (p) => api(`/loan-products${query(p)}`),
  /** @param {unknown} body @returns {Promise<One<LoanProduct>>} */
  create: (body) => api('/loan-products', { method: 'POST', body, idempotent: true }),
  /** @param {string} id @param {number} version @param {unknown} body @returns {Promise<One<LoanProduct>>} */
  update: (id, version, body) => api(`/loan-products/${id}`, { method: 'PATCH', ifMatch: version, body }),
};

export const organization = {
  /** @returns {Promise<One<import('@credx/contracts/responses').Organization>>} */
  get: () => api('/organizations/current'),
  /**
   * @param {number} version @param {unknown} body
   * @returns {Promise<One<import('@credx/contracts/responses').Organization>>}
   */
  update: (version, body) => api('/organizations/current', { method: 'PATCH', ifMatch: version, body }),
};

export const users = {
  /** @param {{ cursor?: string }} [p] @returns {Promise<Page<Member>>} */
  list: (p = {}) => api(`/users${query(p)}`),
  /** @param {unknown} body @returns {Promise<One<import('@credx/contracts/responses').Invitation>>} */
  invite: (body) => api('/auth/invitations', { method: 'POST', body }),
  /** @param {string} id @param {number} version @param {unknown} body @returns {Promise<One<Member>>} */
  changeRole: (id, version, body) => api(`/users/${id}/role`, { method: 'PATCH', ifMatch: version, body }),
  /** @param {string} id @param {'deactivate' | 'reactivate'} verb @param {number} version @returns {Promise<One<Member>>} */
  setStatus: (id, verb, version) =>
    api(`/users/${id}/${verb}`, { method: 'POST', ifMatch: version, idempotent: true }),
};

export const calculations = {
  /** @param {unknown} body @returns {Promise<One<import('@credx/contracts/responses').EmiResult>>} */
  emi: (body) => api('/calculations/emi', { method: 'POST', body }),
  /** @param {unknown} body @returns {Promise<One<import('@credx/contracts/responses').DtiResult>>} */
  dti: (body) => api('/calculations/dti', { method: 'POST', body }),
};

export const dashboard = {
  /** @returns {Promise<One<import('@credx/contracts/responses').DashboardSummary>>} */
  summary: () => api('/dashboard/summary'),
};
