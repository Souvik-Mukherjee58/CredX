// React Query hooks for every read the pages make. Keys are listed here so mutations can invalidate them.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import * as endpoints from '../api/endpoints.js';

export const keys = {
  borrowers: (/** @type {string} */ q) => ['borrowers', q],
  borrower: (/** @type {string} */ id, /** @type {boolean} */ unmask) => ['borrower', id, unmask],
  documents: (/** @type {string} */ id) => ['documents', id],
  applications: (/** @type {Record<string, string>} */ filter) => ['applications', filter],
  application: (/** @type {string} */ id) => ['application', id],
  products: (/** @type {string} */ status) => ['products', status],
  users: () => ['users'],
  assignees: () => ['assignees'],
  organization: () => ['organization'],
  dashboard: () => ['dashboard'],
  cases: (/** @type {Record<string, string | undefined>} */ filter) => ['cases', filter],
  case: (/** @type {string} */ id) => ['case', id],
};

/** Reads a record again and returns it; a failed read rejects. @template T @param {import('@tanstack/react-query').UseQueryResult<import('../api/endpoints.js').One<T>>} result */
export async function latestOf(result) {
  const { data } = await result.refetch({ throwOnError: true });
  if (!data) throw new Error('The latest data could not be loaded.');
  return data.data;
}

/** One page of borrowers. @param {string} q @param {{ cursor?: string }} [page] */
export const useBorrowers = (q, page = {}) =>
  useQuery({
    queryKey: [...keys.borrowers(q), page],
    queryFn: () => endpoints.borrowers.list({ q, limit: 25, cursor: page.cursor }),
  });

/** An unmasked read is audited, so it is not kept: each time it is shown again it is read again. @param {string} id @param {boolean} unmask @param {boolean} [enabled] */
export const useBorrower = (id, unmask, enabled = true) =>
  useQuery({
    queryKey: keys.borrower(id, unmask),
    queryFn: () => endpoints.borrowers.get(id, unmask),
    enabled,
    ...(unmask ? { gcTime: 0 } : {}),
  });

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

/** One page of products ('' for every status). @param {string} status @param {{ cursor?: string }} [page] */
export const useProducts = (status, page = {}) =>
  useQuery({
    queryKey: [...keys.products(status), page],
    queryFn: () => endpoints.products.list({ status, limit: 25, cursor: page.cursor }),
  });

/** The underwriting queue, one page at a time. @param {{ status?: string, assignee?: string, cursor?: string }} filter */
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

/** @type {{ cursor?: string }} */
const FIRST_PAGE = {};

/**
 * Every record of a list, one page after another, for a picker. A record that moves between pages while they are read
 * appears once.
 * @template T
 * @param {readonly unknown[]} queryKey
 * @param {(cursor: string | undefined) => Promise<import('../api/endpoints.js').Page<T>>} read
 * @param {(record: T) => string} idOf @param {boolean} [enabled]
 */
function usePages(queryKey, read, idOf, enabled = true) {
  const result = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => read(pageParam),
    initialPageParam: FIRST_PAGE.cursor,
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
    enabled,
  });
  const pages = result.data?.pages ?? [];
  const records = new Map(pages.flatMap((page) => page.data).map((r) => [idOf(r), r]));
  return { result, records: [...records.values()] };
}

const byId = (/** @type {{ id: string }} */ r) => r.id;

/** @param {string} q a name prefix, '' for every borrower */
export const useBorrowerPages = (q) =>
  usePages(
    [...keys.borrowers(q), 'pages'],
    (cursor) => endpoints.borrowers.list({ q, limit: 100, cursor }),
    byId,
  );

/** @param {string} status '' for every status */
export const useProductPages = (status) =>
  usePages(
    [...keys.products(status), 'pages'],
    (cursor) => endpoints.products.list({ status, limit: 100, cursor }),
    byId,
  );

/** Members a case may be assigned to. @param {boolean} enabled */
export const useAssigneePages = (enabled) =>
  usePages(
    keys.assignees(),
    (cursor) => endpoints.underwriting.assignees({ cursor }),
    (m) => m.userId,
    enabled,
  );
