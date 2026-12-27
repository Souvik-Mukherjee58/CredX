// Create an application (G1-4) and edit a DRAFT (G1-6) (FR-APP-01, FR-APP-04).
import { useNavigate, useParams } from 'react-router';
import * as endpoints from '../../api/endpoints.js';
import { latestOf, useApplication, useBorrowers, useProducts } from '../../hooks/queries.js';
import { useRecordForm } from '../../hooks/useRecordForm.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { LoadStatus, Loaded } from '../../components/states.jsx';
import {
  ApplicationForm,
  ApplicationEditForm,
  applicationCreateRequest,
  applicationUpdateRequest,
} from '../../forms/application.forms.js';
import { minorToRupees } from '../../lib/money.js';
import { Button, Input, Select, FormError, PageTitle } from '../../components/ui.jsx';

/** @param {{ field: (name: string) => Record<string, unknown> }} p */
function TermsFields({ field }) {
  return (
    <>
      <Input label="Amount (₹)" inputMode="decimal" {...field('amount')} />
      <Input label="Tenure (months)" type="number" {...field('tenureMonths')} />
      <Input label="Purpose" maxLength={500} {...field('purpose')} />
    </>
  );
}

/** @param {{ borrowers: { value: string, label: string }[], products: { value: string, label: string }[] }} p */
function NewApplicationForm({ borrowers, products }) {
  const navigate = useNavigate();
  const { field, submit, error, busy } = useZodForm(ApplicationForm, {
    defaultValues: {
      borrowerId: borrowers[0].value,
      productId: products[0].value,
      amount: '',
      tenureMonths: '',
      purpose: '',
    },
    onSubmit: async (v) => {
      const res = await endpoints.applications.create(applicationCreateRequest(v));
      navigate(`/applications/${res.data.id}`);
    },
  });
  return (
    <form onSubmit={submit} noValidate className="flex max-w-lg flex-col gap-4">
      <PageTitle>New application</PageTitle>
      <FormError error={error} />
      <Select label="Borrower" options={borrowers} {...field('borrowerId')} />
      <Select label="Loan product" options={products} {...field('productId')} />
      <TermsFields field={field} />
      <Button type="submit" disabled={busy}>
        Create application
      </Button>
    </form>
  );
}

export function ApplicationNewPage() {
  const products = useProducts('ACTIVE', { limit: 100 });
  const borrowers = useBorrowers('', { limit: 100 });
  if (!products.data || !borrowers.data)
    return (
      <>
        <LoadStatus result={products} name="loan products" />
        <LoadStatus result={borrowers} name="borrowers" />
      </>
    );
  const productOptions = products.data.data.map((p) => ({
    value: p.id,
    label: `${p.code} · ${p.name}`,
  }));
  const borrowerOptions = borrowers.data.data.map((b) => ({
    value: b.id,
    label: `${b.fullName} (${b.panMasked})`,
  }));
  if (productOptions.length === 0 || borrowerOptions.length === 0)
    return <p>Create a loan product and a borrower first.</p>;
  return <NewApplicationForm borrowers={borrowerOptions} products={productOptions} />;
}

/** @param {{ a: { id: string, version: number, referenceNo: string, amount: { amountMinor: string }, tenureMonths: number, purpose: string }, load: () => Promise<any> }} p */
function EditApplicationForm({ a, load }) {
  const navigate = useNavigate();
  const { field, submit, error, busy, loadLatest } = useRecordForm(ApplicationEditForm, {
    record: a,
    toValues: (saved) => ({
      amount: minorToRupees(saved.amount.amountMinor),
      tenureMonths: String(saved.tenureMonths),
      purpose: saved.purpose,
    }),
    load,
    onSubmit: async (v, base) => {
      await endpoints.applications.update(a.id, base.version, applicationUpdateRequest(v));
      navigate(`/applications/${a.id}`);
    },
  });
  return (
    <form onSubmit={submit} noValidate className="flex max-w-lg flex-col gap-4">
      <PageTitle>Edit application {a.referenceNo}</PageTitle>
      <FormError error={error} onReload={loadLatest} />
      <TermsFields field={field} />
      <Button type="submit" disabled={busy}>
        Save changes
      </Button>
    </form>
  );
}

export function ApplicationEditPage() {
  const { id = '' } = useParams();
  const app = useApplication(id);
  return (
    <Loaded result={app} name="application">
      {(body) => <EditApplicationForm a={body.data} load={() => latestOf(app)} />}
    </Loaded>
  );
}
