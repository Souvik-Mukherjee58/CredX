// Borrower list, name-prefix filter and exact PAN or phone search (FR-BOR-02, FR-BOR-03).
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import * as endpoints from '../../api/endpoints.js';
import { useBorrowers } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { SearchForm, searchRequest } from '../../forms/borrower.forms.js';
import { labelOf } from '../../lib/labels.js';
import { useCan } from '../../session.jsx';
import { Button, Table, MoneyText, PageTitle } from '../../components/ui.jsx';
import { Input, FormError } from '../../components/fields.jsx';
import { PagedTable } from '../../components/lists.jsx';

/** @typedef {import('../../api/endpoints.js').Borrower} Borrower */

/** @type {import('../../components/ui.jsx').Column<Borrower>[]} */
export const BORROWER_COLUMNS = [
  {
    key: 'fullName',
    label: 'Name',
    render: (b) => (
      <Link className="text-blue-800 underline" to={`/borrowers/${b.id}`}>
        {b.fullName}
      </Link>
    ),
  },
  { key: 'panMasked', label: 'PAN' },
  {
    key: 'employmentType',
    label: 'Employment',
    render: (b) => labelOf('EmploymentType', b.employmentType),
  },
  { key: 'income', label: 'Monthly income', render: (b) => <MoneyText value={b.declaredMonthlyIncome} /> },
];

export function BorrowersPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  /** @type {[Borrower[] | null | undefined, (found: Borrower[] | null) => void]} */
  const [found, setFound] = useState();
  const pages = useCursorPages();
  const list = useBorrowers(q, { cursor: pages.cursor });
  // Only the newest search may show its result or its failure; a new filter or an edited search clears an old result.
  const latest = useRef(0);
  const clearFound = () => {
    latest.current += 1;
    setFound(null);
  };
  const search = useZodForm(SearchForm, {
    defaultValues: { exact: '' },
    keepsText: false,
    onSubmit: async (v) => {
      latest.current += 1;
      const mine = latest.current;
      try {
        const { data } = await endpoints.borrowers.search(searchRequest(v));
        if (mine === latest.current) setFound(data);
      } catch (err) {
        if (mine === latest.current) throw err;
      }
    },
  });
  const exact = search.field('exact');
  return (
    <section>
      <PageTitle
        actions={
          can('borrowers:write') && (
            <Link className="rounded bg-blue-700 px-4 py-2 text-sm text-white" to="/borrowers/new">
              New borrower
            </Link>
          )
        }
      >
        Borrowers
      </PageTitle>
      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <Input
          label="Search by name prefix"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            pages.reset();
            clearFound();
          }}
        />
        <form onSubmit={search.submit} noValidate className="flex items-end gap-2">
          <div className="flex-1">
            <Input
              label="Exact PAN or phone (+91…)"
              {...exact}
              onChange={(e) => {
                clearFound();
                return exact.onChange(e);
              }}
            />
          </div>
          <Button type="submit" variant="secondary">
            Find
          </Button>
        </form>
      </div>
      <FormError error={search.error} />
      {found ? (
        <Table
          caption="Borrowers"
          columns={BORROWER_COLUMNS}
          rows={found}
          rowKey={(b) => b.id}
          empty="No borrower has this PAN or phone."
        />
      ) : (
        <PagedTable
          caption="Borrowers"
          columns={BORROWER_COLUMNS}
          result={list}
          pages={pages}
          rowKey={(b) => b.id}
        />
      )}
    </section>
  );
}
