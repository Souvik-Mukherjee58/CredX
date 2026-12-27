// The record a save returned, shown at once: the page does not depend on the read that follows, which may be slow or fail.
import { keys } from './queries.js';

/** @typedef {import('@tanstack/react-query').QueryClient} QueryClient */
/** @template T @typedef {{ data: T[] }} Rows */
/** @template T @typedef {Rows<T> | { pages: Rows<T>[] } | undefined} CachedList one page, or the pages of a picker */

/**
 * Shows the saved record under its key. A read that began before the save is dropped: its answer is older.
 * @template T @param {QueryClient} qc @param {readonly unknown[]} queryKey @param {T} saved
 */
export async function showSaved(qc, queryKey, saved) {
  await qc.cancelQueries({ queryKey, exact: true });
  qc.setQueryData(queryKey, saved);
}

/**
 * Replaces a record in every cached list under `queryKey`.
 * @template {object} T @param {QueryClient} qc @param {readonly unknown[]} queryKey @param {T} record
 * @param {(record: T) => string} idOf
 */
export function showSavedInLists(qc, queryKey, record, idOf) {
  /** @param {Rows<T>} page */
  const swap = (page) => ({
    ...page,
    data: page.data.map((r) => (idOf(r) === idOf(record) ? { ...r, ...record } : r)),
  });
  qc.setQueriesData({ queryKey }, (/** @type {CachedList<T>} */ cached) => {
    if (!cached) return cached;
    return 'pages' in cached ? { ...cached, pages: cached.pages.map(swap) } : swap(cached);
  });
}

/** @typedef {import('../api/endpoints.js').One<import('@credx/contracts/responses').UnderwritingCaseDetail>} CaseDetail */

/**
 * Shows the case an action saved on its page. The name of a new assignee comes with the next read.
 * @param {QueryClient} qc @param {import('@credx/contracts/responses').UnderwritingCase} kase
 */
export function showSavedCase(qc, kase) {
  qc.setQueryData(keys.case(kase.id), (/** @type {CaseDetail | undefined} */ shown) => {
    if (!shown) return shown;
    const sameAssignee = kase.assigneeId === shown.data.case.assigneeId;
    const assigneeName = sameAssignee ? shown.data.assigneeName : null;
    return { ...shown, data: { ...shown.data, case: kase, assigneeName } };
  });
}
