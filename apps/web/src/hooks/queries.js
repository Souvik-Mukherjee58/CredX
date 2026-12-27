// React Query hooks for every read the pages make. Keys are listed here so mutations can invalidate them.
import { useQuery } from '@tanstack/react-query';
import * as endpoints from '../api/endpoints.js';

export const keys = {
  borrowers: (/** @type {string} */ q) => ['borrowers', q],
  borrower: (/** @type {string} */ id, /** @type {boolean} */ unmask) => ['borrower', id, unmask],
  documents: (/** @type {string} */ id) => ['documents', id],
  applications: (/** @type {Record<string, string>} */ filter) => ['applications', filter],
  application: (/** @type {string} */ id) => ['application', id],
  products: (/** @type {string} */ status) => ['products', status],
  users: () => ['users'],
  organization: () => ['organization'],
  dashboard: () => ['dashboard'],
  cases: (/** @type {Record<string, string | undefined>} */ filter) => ['cases', filter],
  case: (/** @type {string} */ id) => ['case', id],
};

/** Reads a record again and returns it; a failed read rejects. @param {{ refetch: (o: { throwOnError: true }) => Promise<{ data?: any }> }} result */
export const latestOf = async (result) => (await result.refetch({ throwOnError: true })).data.data;

/** One page of borrowers; `limit` 100 serves a picker. @param {string} q @param {{ cursor?: string, limit?: number }} [page] */
export const useBorrowers = (q, page = {}) =>
  useQuery({
    queryKey: [...keys.borrowers(q), page],
    queryFn: () => endpoints.borrowers.list({ q, limit: page.limit ?? 25, cursor: page.cursor }),
  });

/** @param {string} id @param {boolean} unmask */
export const useBorrower = (id, unmask) =>
  useQuery({ queryKey: keys.borrower(id, unmask), queryFn: () => endpoints.borrowers.get(id, unmask) });

/** @param {string} id @param {string} [cursor] */
export const useDocuments = (id, cursor) =>
  useQuery({
    queryKey: [...keys.documents(id), cursor],
    queryFn: () => endpoints.borrowers.documents(id, { cursor }),
  });

/** @param {{ status?: string, borrowerId?: string }} filter @param {string} [cursor] */
export const useApplications = (filter, cursor) =>
  useQuery({
    queryKey: [...keys.applications(filter), cursor],
    queryFn: () => endpoints.applications.list({ ...filter, cursor }),
  });

/** @param {string} id */
export const useApplication = (id) =>
  useQuery({ queryKey: keys.application(id), queryFn: () => endpoints.applications.get(id) });

/** History is refetched whenever the application's version changes. @param {string} id @param {number | undefined} version @param {string} [cursor] */
export const useHistory = (id, version, cursor) =>
  useQuery({
    queryKey: [...keys.application(id), 'history', version, cursor],
    queryFn: () => endpoints.applications.history(id, { cursor }),
    enabled: version !== undefined,
  });

/** One page of products ('' for every status); `limit` 100 serves a picker. @param {string} status @param {{ cursor?: string, limit?: number }} [page] */
export const useProducts = (status, page = {}) =>
  useQuery({
    queryKey: [...keys.products(status), page],
    queryFn: () => endpoints.products.list({ status, limit: page.limit ?? 25, cursor: page.cursor }),
  });

/** The underwriting queue, one page at a time. @param {{ status?: string, cursor?: string }} filter */
export const useCases = (filter) =>
  useQuery({
    queryKey: keys.cases(filter),
    queryFn: () => endpoints.underwriting.list({ ...filter, limit: 25 }),
  });

/** @param {string} id */
export const useCase = (id) =>
  useQuery({ queryKey: keys.case(id), queryFn: () => endpoints.underwriting.get(id) });

/** @param {string} [cursor] */
export const useUsers = (cursor) =>
  useQuery({ queryKey: [...keys.users(), cursor], queryFn: () => endpoints.users.list({ cursor }) });
export const useOrganization = () =>
  useQuery({ queryKey: keys.organization(), queryFn: endpoints.organization.get });
export const useDashboard = () =>
  useQuery({ queryKey: keys.dashboard(), queryFn: endpoints.dashboard.summary });
