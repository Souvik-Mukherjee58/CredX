// List components (task 9): a filter that resets paging, a table of one API page, and its cursor pager.
import { Button, Select, Table } from './ui.jsx';

/** A list filter: changing it goes back to the first page, so a cursor made for another filter is never sent. */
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

/** A table of one page of an API list (a React Query result) with its pager. */
export function PagedTable({ caption, columns, result, pages, rowKey }) {
  const body = result.data;
  return (
    <>
      <Table caption={caption} columns={columns} rows={body?.data ?? []} rowKey={rowKey} />
      <Pager pages={pages} nextCursor={body?.meta?.nextCursor} />
    </>
  );
}

/** Next, previous and first page for a cursor list. @param {{ pages: ReturnType<typeof import('../hooks/useCursorPages.js').useCursorPages>, nextCursor?: string | null }} p */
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
