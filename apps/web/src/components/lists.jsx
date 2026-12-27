// List components: a filter that resets paging, a table of one API page, and its cursor pager.
import { LoadStatus } from './states.jsx';
import { Button, Table } from './ui.jsx';
import { Select } from './fields.jsx';

/** @typedef {ReturnType<typeof import('../hooks/useCursorPages.js').useCursorPages>} CursorPages */

/** A list filter: changing it goes back to the first page, so a cursor made for another filter is never sent. @param {{ label: string, value: string, options: import('./ui.jsx').Option[], onChange: (value: string) => void, pages: CursorPages }} p */
export function FilterSelect({ label, value, options, onChange, pages }) {
  return (
    <div className="mb-4 max-w-xs">
      <Select
        label={label}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          pages.reset();
        }}
        options={options}
      />
    </div>
  );
}

/**
 * A table of one page of an API list (a React Query result) with its states and pager.
 * @template T
 * @param {{ caption: string, columns: import('./ui.jsx').Column<T>[], pages: CursorPages, rowKey: (row: T) => string,
 *   result: import('./states.jsx').QueryResult<import('../api/endpoints.js').Page<T>> }} p
 */
export function PagedTable({ caption, columns, result, pages, rowKey }) {
  const body = result.data;
  const rows = body?.data ?? [];
  return (
    <div aria-busy={result.isFetching}>
      <LoadStatus result={result} name={caption.toLowerCase()} empty={rows.length === 0} />
      {rows.length > 0 && <Table caption={caption} columns={columns} rows={rows} rowKey={rowKey} />}
      <Pager pages={pages} nextCursor={body?.meta.nextCursor} />
    </div>
  );
}

/** Next, previous and first page for a cursor list. @param {{ pages: CursorPages, nextCursor?: string | null }} p */
export function Pager({ pages, nextCursor }) {
  if (pages.isFirst && !nextCursor) return null;
  return (
    <nav aria-label="Pages" className="mt-3 flex gap-2">
      {!pages.isFirst && (
        <>
          <Button variant="secondary" onClick={pages.reset}>
            First page
          </Button>
          <Button variant="secondary" onClick={pages.previous}>
            Previous page
          </Button>
        </>
      )}
      {nextCursor && (
        <Button variant="secondary" onClick={() => pages.next(nextCursor)}>
          Next page
        </Button>
      )}
    </nav>
  );
}
