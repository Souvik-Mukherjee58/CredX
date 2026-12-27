// Loan products (FR-PRD-01): list and create with amount, tenure and rate bounds, and the maker approval limit (finish
// run): above it a maker must refer a case to a checker. A product without one is flagged in the list.
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { useProductPages, useProducts } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import { usePanel } from '../../hooks/usePanel.js';
import {
  ProductForm,
  PRODUCT_FIELDS,
  productRequest,
  LimitForm,
  limitRequest,
} from '../../forms/admin.forms.js';
import { rateToPercent } from '../../lib/money.js';
import { useCan } from '../../session.jsx';
import { Button, Badge, MoneyText, PageTitle } from '../../components/ui.jsx';
import { Input, FormError } from '../../components/fields.jsx';
import { showSavedInLists } from '../../hooks/saved.js';
import { RecordPicker } from '../../components/picker.jsx';
import { PagedTable } from '../../components/lists.jsx';
import { PartlySaved } from '../../components/states.jsx';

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

/** @type {import('../../components/ui.jsx').Column<import('../../api/endpoints.js').LoanProduct>[]} */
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
  { key: 'status', label: 'Status', render: (p) => <Badge of="ProductStatus" value={p.status} /> },
];

function CreateProduct() {
  const qc = useQueryClient();
  const { field, submit, error, busy, partlySaved } = useZodForm(ProductForm, {
    defaultValues: EMPTY,
    apiFields: PRODUCT_FIELDS,
    onSubmit: async (v) => {
      await endpoints.products.create(productRequest(v));
    },
    afterSave: () => EMPTY,
    onSaved: () => void qc.invalidateQueries({ queryKey: ['products'] }),
  });
  return (
    <form
      onSubmit={submit}
      noValidate
      className="mb-6 grid max-w-3xl gap-3 sm:grid-cols-2 rounded bg-white p-4"
    >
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
      <div className="sm:col-span-2">
        <FormError error={error} />
        <PartlySaved shown={partlySaved !== undefined} record="product" />
        <Button type="submit" disabled={busy}>
          Create product
        </Button>
      </div>
    </form>
  );
}

function LimitEditor() {
  const qc = useQueryClient();
  const { result, records } = useProductPages('');
  const panel = usePanel();
  const { field, choice, submit, busy } = useZodForm(LimitForm, {
    defaultValues: { productId: '', limit: '' },
    apiFields: { makerApprovalLimit: 'limit' },
    onSubmit: (v) => save(v.limit),
    panel,
    afterSave: (sent) => ({ ...sent, limit: '' }),
  });
  const product = choice('productId');
  const chosen = records.find((p) => p.id === product.value);
  const reload = () => qc.invalidateQueries({ queryKey: ['products'] });
  /** Saves against the version whose limit is on the screen. @param {string | null} limit */
  async function save(limit) {
    if (!chosen) throw new Error('Choose the product again: it is no longer among those loaded.');
    const { data } = await endpoints.products.update(chosen.id, chosen.version, limitRequest(limit));
    showSavedInLists(qc, ['products'], data, (p) => p.id);
    void reload(); // the limit is saved, however long this takes
  }
  const remove = useAction(async () => save(null), {
    confirm: () => 'Remove the limit? A maker could then approve any amount alone.',
    panel,
  });
  return (
    <section aria-label="Maker approval limit" className="mt-6 max-w-3xl rounded bg-white p-4">
      <h2 className="mb-2 text-lg font-semibold">Maker approval limit</h2>
      <form onSubmit={submit} noValidate className="flex flex-col items-start gap-3">
        <RecordPicker
          label="Product"
          name="loan products"
          result={result}
          options={records.map((p) => ({ value: p.id, label: `${p.code} ${p.name}` }))}
          {...product}
        />
        {chosen && (
          <p>
            Current limit:{' '}
            {chosen.makerApprovalLimit ? <MoneyText value={chosen.makerApprovalLimit} /> : NO_LIMIT}
          </p>
        )}
        <Input label="Limit (₹)" inputMode="decimal" {...field('limit')} />
        <div className="flex gap-3">
          <Button type="submit" disabled={busy}>
            Save limit
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !chosen?.makerApprovalLimit}
            onClick={() => remove.run()}
          >
            Remove limit
          </Button>
        </div>
      </form>
      <FormError
        error={panel.error}
        onReload={async () => {
          await reload();
          panel.clear();
        }}
      />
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
      <PagedTable
        caption="Loan products"
        columns={COLUMNS}
        result={products}
        pages={pages}
        rowKey={(p) => p.id}
      />
      {can('products:manage') && <LimitEditor />}
    </section>
  );
}
