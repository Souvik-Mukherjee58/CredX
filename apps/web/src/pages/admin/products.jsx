// Loan products (FR-PRD-01): list and create with amount, tenure and rate bounds, and the maker approval limit (finish
// run, task 3): above it a maker must refer a case to a checker. A product without one is flagged in the list.
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { useProducts } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import { ProductForm, productRequest, LimitForm, limitRequest } from '../../forms/admin.forms.js';
import { rateToPercent } from '../../lib/money.js';
import { useCan } from '../../session.jsx';
import {
  Button,
  Input,
  Select,
  Table,
  Badge,
  MoneyText,
  FormError,
  PageTitle,
} from '../../components/ui.jsx';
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
  makerApprovalLimit: '',
};

const NO_LIMIT = 'No limit: a maker approves any amount alone';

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
  {
    key: 'limit',
    label: 'Maker approval limit',
    render: (p) =>
      p.makerApprovalLimit ? (
        <MoneyText value={p.makerApprovalLimit} />
      ) : (
        <span className="font-medium text-amber-900">⚠ {NO_LIMIT}</span>
      ),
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
      <Input
        label="Maker approval limit (₹)"
        inputMode="decimal"
        hint="Above it a maker must refer to a checker. Leave empty for no limit."
        {...field('makerApprovalLimit')}
      />
      <div className="col-span-2">
        <FormError error={error} />
        <Button type="submit" disabled={busy}>
          Create product
        </Button>
      </div>
    </form>
  );
}

/** @param {{ products: { id: string, code: string, name: string, version: number }[] }} p */
function LimitEditor({ products }) {
  const qc = useQueryClient();

  const first = products[0]?.id ?? '';
  const { field, submit, error, busy, form } = useZodForm(LimitForm, {
    defaultValues: { productId: first, limit: '' },
    onSubmit: async (v) => save(v.productId, v.limit),
  });
  /** @param {string} id @param {string | null} limit */
  async function save(id, limit) {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    await endpoints.products.update(p.id, p.version, limitRequest(limit));
    await qc.invalidateQueries({ queryKey: ['products'] });
  }
  // A failed removal (409, 403) is shown like a failed save, never an unhandled rejection (review round 2, finding 8).
  const remove = useAction(async () => save(form.getValues('productId') || first, null));
  if (products.length === 0) return null;
  const options = products.map((p) => ({ value: p.id, label: `${p.code} ${p.name}` }));
  return (
    <section aria-label="Maker approval limit" className="mt-6 max-w-3xl rounded bg-white p-4">
      <h2 className="mb-2 text-lg font-semibold">Maker approval limit</h2>
      <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
        <Select label="Product" options={options} {...field('productId')} />
        <Input label="Limit (₹)" inputMode="decimal" {...field('limit')} />
        <Button type="submit" disabled={busy || remove.busy}>
          Save limit
        </Button>
        <Button type="button" variant="secondary" disabled={busy || remove.busy} onClick={() => remove.run()}>
          Remove limit
        </Button>
      </form>
      <FormError error={error ?? remove.error} />
    </section>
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
      {can('products:manage') && products.data && (
        <LimitEditor key={products.data.data[0]?.id ?? 'none'} products={products.data.data} />
      )}
    </section>
  );
}
