// Loan products (FR-PRD-01): list and create with amount, tenure and rate bounds.
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { useProducts } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { ProductForm, productRequest } from '../../forms/admin.forms.js';
import { rateToPercent } from '../../lib/money.js';
import { useCan } from '../../session.jsx';
import { Button, Input, Table, Badge, MoneyText, FormError, PageTitle } from '../../components/ui.jsx';
import { Pager } from '../../components/lists.jsx';

const EMPTY = {
  code: '',
  name: '',
  minAmount: '',
  maxAmount: '',
  minTenure: '',
  maxTenure: '',
  minRate: '',
  maxRate: '',
};

const COLUMNS = [
  { key: 'code', label: 'Code' },
  { key: 'name', label: 'Name' },
  {
    key: 'range',
    label: 'Amount range',
    render: (p) => (
      <span>
        <MoneyText value={p.minAmount} /> to <MoneyText value={p.maxAmount} />
      </span>
    ),
  },
  {
    key: 'rate',
    label: 'Rate',
    render: (p) => `${rateToPercent(p.minAnnualRate)}% to ${rateToPercent(p.maxAnnualRate)}%`,
  },
  { key: 'status', label: 'Status', render: (p) => <Badge value={p.status} /> },
];

function CreateProduct() {
  const qc = useQueryClient();
  const { field, submit, error, busy, form } = useZodForm(ProductForm, {
    defaultValues: EMPTY,
    onSubmit: async (v) => {
      await endpoints.products.create(productRequest(v));
      form.reset(EMPTY);
      await qc.invalidateQueries({ queryKey: ['products'] });
    },
  });
  return (
    <form onSubmit={submit} noValidate className="mb-6 grid max-w-3xl grid-cols-2 gap-3 rounded bg-white p-4">
      <Input label="Code" {...field('code')} />
      <Input label="Name" {...field('name')} />
      <Input label="Minimum amount (₹)" inputMode="decimal" {...field('minAmount')} />
      <Input label="Maximum amount (₹)" inputMode="decimal" {...field('maxAmount')} />
      <Input label="Minimum tenure (months)" type="number" {...field('minTenure')} />
      <Input label="Maximum tenure (months)" type="number" {...field('maxTenure')} />
      <Input label="Minimum annual rate (%)" inputMode="decimal" {...field('minRate')} />
      <Input label="Maximum annual rate (%)" inputMode="decimal" {...field('maxRate')} />
      <div className="col-span-2">
        <FormError error={error} />
        <Button type="submit" disabled={busy}>
          Create product
        </Button>
      </div>
    </form>
  );
}

export function ProductsPage() {
  const can = useCan();
  const pages = useCursorPages();
  const products = useProducts('', { cursor: pages.cursor });
  return (
    <section>
      <PageTitle>Loan products</PageTitle>
      {can('products:manage') && <CreateProduct />}
      <FormError error={products.error} />
      <Table
        caption="Loan products"
        columns={COLUMNS}
        rows={products.data?.data ?? []}
        rowKey={(p) => p.id}
      />
      <Pager pages={pages} nextCursor={products.data?.meta?.nextCursor} />
    </section>
  );
}
