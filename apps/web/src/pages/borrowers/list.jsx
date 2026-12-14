// Borrower list, name-prefix filter and exact PAN or phone search (FR-BOR-02, FR-BOR-03).
import { useState } from 'react';
import { Link } from 'react-router';
import * as endpoints from '../../api/endpoints.js';
import { useBorrowers } from '../../hooks/queries.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { SearchForm, searchRequest } from '../../forms/borrower.forms.js';
import { useCan } from '../../session.jsx';
import { Button, Input, Table, MoneyText, FormError, PageTitle } from '../../components/ui.jsx';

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
  { key: 'employmentType', label: 'Employment' },
  { key: 'income', label: 'Monthly income', render: (b) => <MoneyText value={b.declaredMonthlyIncome} /> },
];

export function BorrowersPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const list = useBorrowers(q);
  const search = useZodForm(SearchForm, {
    defaultValues: { exact: '' },
    onSubmit: async (v) => setFound((await endpoints.borrowers.search(searchRequest(v))).data),
  });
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
        <Input label="Search by name prefix" value={q} onChange={(e) => setQ(e.target.value)} />
        <form onSubmit={search.submit} noValidate className="flex items-end gap-2">
          <div className="flex-1">
            <Input label="Exact PAN or phone (+91…)" {...search.field('exact')} />
          </div>
          <Button type="submit" variant="secondary">
            Find
          </Button>
        </form>
      </div>
      <FormError error={search.error ?? list.error} />
      <Table
        caption="Borrowers"
        columns={BORROWER_COLUMNS}
        rows={found ?? list.data?.data ?? []}
        rowKey={(b) => b.id}
      />
    </section>
  );
}
