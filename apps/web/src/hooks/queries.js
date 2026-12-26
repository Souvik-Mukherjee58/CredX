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

/** @param {string} q */
export const useBorrowers = (q) =>
  useQuery({ queryKey: keys.borrowers(q), queryFn: () => endpoints.borrowers.list({ q, limit: 100 }) });

/** @param {string} id @param {boolean} unmask */
export const useBorrower = (id, unmask) =>
  useQuery({ queryKey: keys.borrower(id, unmask), queryFn: () => endpoints.borrowers.get(id, unmask) });

/** @param {string} id */
export const useDocuments = (id) =>
  useQuery({ queryKey: keys.documents(id), queryFn: () => endpoints.borrowers.documents(id) });

/** @param {{ status?: string, borrowerId?: string }} filter */
export const useApplications = (filter) =>
  useQuery({ queryKey: keys.applications(filter), queryFn: () => endpoints.applications.list(filter) });

/** @param {string} id */
export const useApplication = (id) =>
  useQuery({ queryKey: keys.application(id), queryFn: () => endpoints.applications.get(id) });

/** History is refetched whenever the application's version changes. @param {string} id @param {number | undefined} version */
export const useHistory = (id, version) =>
  useQuery({
    queryKey: [...keys.application(id), 'history', version],
    queryFn: () => endpoints.applications.history(id),
    enabled: version !== undefined,
  });

/** @param {string} status '' for every status */
export const useProducts = (status) =>
  useQuery({
    queryKey: keys.products(status),
    queryFn: () => endpoints.products.list({ status, limit: 100 }),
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

export const useUsers = () => useQuery({ queryKey: keys.users(), queryFn: endpoints.users.list });
export const useOrganization = () =>
  useQuery({ queryKey: keys.organization(), queryFn: endpoints.organization.get });
export const useDashboard = () =>
  useQuery({ queryKey: keys.dashboard(), queryFn: endpoints.dashboard.summary });
