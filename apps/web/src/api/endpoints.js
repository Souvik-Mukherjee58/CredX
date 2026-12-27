// One function per API operation used by the web app. Bodies are built and validated by src/forms.
import { api } from './client.js';

/** @param {Record<string, string | number | undefined>} params */
export function query(params) {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : '';
}

export const auth = {
  /** @param {unknown} body */ register: (body) =>
    api('/auth/register-organization', { method: 'POST', body }),
  /** @param {unknown} body */ login: (body) => api('/auth/login', { method: 'POST', body }),
  /** @param {unknown} body */ accept: (body) => api('/auth/invitations/accept', { method: 'POST', body }),
};

export const borrowers = {
  /** @param {{ q?: string, limit?: number, cursor?: string }} p */ list: (p) => api(`/borrowers${query(p)}`),
  /** @param {unknown} body */ search: (body) => api('/borrowers/search', { method: 'POST', body }),
  /** @param {unknown} body */ create: (body) =>
    api('/borrowers', { method: 'POST', body, idempotent: true }),
  /** @param {string} id @param {boolean} unmask */
  get: (id, unmask) => api(`/borrowers/${id}${unmask ? '?unmask=true' : ''}`),
  /** @param {string} id @param {number} version @param {unknown} body */
  update: (id, version, body) => api(`/borrowers/${id}`, { method: 'PATCH', ifMatch: version, body }),
  /** @param {string} id @param {number} version */
  remove: (id, version) => api(`/borrowers/${id}`, { method: 'DELETE', ifMatch: version }),
  /** @param {string} id @param {{ cursor?: string }} [p] */
  documents: (id, p = {}) => api(`/borrowers/${id}/documents${query(p)}`),
  /** @param {string} id @param {FormData} form */
  upload: (id, form) => api(`/borrowers/${id}/documents`, { method: 'POST', form }),
};

export const documents = {
  /** @param {string} id */ content: (id) => api(`/documents/${id}/content`, { raw: true }),
};

export const applications = {
  /** @param {{ status?: string, borrowerId?: string, limit?: number, cursor?: string }} p */
  list: (p) => api(`/loan-applications${query(p)}`),
  /** @param {unknown} body */
  create: (body) => api('/loan-applications', { method: 'POST', body, idempotent: true }),
  /** @param {string} id */ get: (id) => api(`/loan-applications/${id}`),
  /** @param {string} id @param {{ cursor?: string }} [p] */
  history: (id, p = {}) => api(`/loan-applications/${id}/history${query(p)}`),
  /** @param {string} id @param {number} version @param {unknown} body */
  update: (id, version, body) => api(`/loan-applications/${id}`, { method: 'PATCH', ifMatch: version, body }),
  /** @param {string} id @param {{ verb: string, version: number, body: unknown }} a */
  act: (id, a) =>
    api(`/loan-applications/${id}/actions/${a.verb}`, {
      method: 'POST',
      ifMatch: a.version,
      body: a.body,
      idempotent: true,
    }),
  /** @param {string} id @param {number} version @param {unknown} body */
  assess: (id, version, body) =>
    api(`/loan-applications/${id}/assessment`, { method: 'POST', ifMatch: version, body, idempotent: true }),
};

export const underwriting = {
  /** @param {{ status?: string, cursor?: string, limit?: number }} p */
  list: (p) => api(`/underwriting/cases${query(p)}`),
  /** @param {string} id */ get: (id) => api(`/underwriting/cases/${id}`),
  /** @param {string} id @param {number} version */
  claim: (id, version) =>
    api(`/underwriting/cases/${id}/claim`, { method: 'POST', ifMatch: version, idempotent: true }),
  /** @param {{ cursor?: string }} [p] */ assignees: (p = {}) => api(`/underwriting/assignees${query(p)}`),
  /** @param {string} id @param {number} version @param {string | null} assigneeId */
  assign: (id, version, assigneeId) =>
    api(`/underwriting/cases/${id}/assign`, {
      method: 'POST',
      ifMatch: version,
      body: { assigneeId },
      idempotent: true,
    }),
  /** @param {string} id @param {number} version @param {unknown} body */
  decide: (id, version, body) =>
    api(`/underwriting/cases/${id}/decisions`, { method: 'POST', ifMatch: version, body, idempotent: true }),
  /** @param {string} id @param {number} version @param {unknown} [body] */
  checkerApprove: (id, version, body = {}) =>
    api(`/underwriting/cases/${id}/checker-approve`, {
      method: 'POST',
      ifMatch: version,
      body,
      idempotent: true,
    }),
  /** @param {string} id @param {number} version @param {unknown} body */
  conditionsMet: (id, version, body) =>
    api(`/underwriting/cases/${id}/conditions-met`, {
      method: 'POST',
      ifMatch: version,
      body,
      idempotent: true,
    }),
  /** @param {string} id @param {number} version @param {unknown} body */
  checkerReturn: (id, version, body) =>
    api(`/underwriting/cases/${id}/checker-return`, {
      method: 'POST',
      ifMatch: version,
      body,
      idempotent: true,
    }),
};

export const products = {
  /** @param {{ status?: string, limit?: number, cursor?: string }} p */ list: (p) =>
    api(`/loan-products${query(p)}`),
  /** @param {unknown} body */ create: (body) =>
    api('/loan-products', { method: 'POST', body, idempotent: true }),
  /** @param {string} id @param {number} version @param {unknown} body */
  update: (id, version, body) => api(`/loan-products/${id}`, { method: 'PATCH', ifMatch: version, body }),
};

export const organization = {
  get: () => api('/organizations/current'),
  /** @param {number} version @param {unknown} body */
  update: (version, body) => api('/organizations/current', { method: 'PATCH', ifMatch: version, body }),
};

export const users = {
  /** @param {{ cursor?: string }} [p] */ list: (p = {}) => api(`/users${query(p)}`),
  /** @param {unknown} body */ invite: (body) => api('/auth/invitations', { method: 'POST', body }),
  /** @param {string} id @param {number} version @param {unknown} body */
  changeRole: (id, version, body) => api(`/users/${id}/role`, { method: 'PATCH', ifMatch: version, body }),
  /** @param {string} id @param {'deactivate' | 'reactivate'} verb @param {number} version */
  setStatus: (id, verb, version) => api(`/users/${id}/${verb}`, { method: 'POST', ifMatch: version }),
};

export const calculations = {
  /** @param {unknown} body */ emi: (body) => api('/calculations/emi', { method: 'POST', body }),
  /** @param {unknown} body */ dti: (body) => api('/calculations/dti', { method: 'POST', body }),
};

export const dashboard = { summary: () => api('/dashboard/summary') };
