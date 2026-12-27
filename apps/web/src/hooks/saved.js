// The record a save returned, shown at once: the page does not depend on the read that follows, which may be slow or fail.

/** @typedef {import('@tanstack/react-query').QueryClient} QueryClient */
/** @template T @typedef {{ data: T[] }} Rows */
/** @template T @typedef {Rows<T> | { pages: Rows<T>[] } | undefined} CachedList one page, or the pages of a picker */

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
