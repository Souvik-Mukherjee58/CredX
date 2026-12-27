// Create an application (G1-4) and edit a DRAFT (G1-6) (FR-APP-01, FR-APP-04).
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys, latestOf, useApplication, useBorrowerPages, useProductPages } from '../../hooks/queries.js';
import { showSaved } from '../../hooks/saved.js';
import { useRecordForm } from '../../hooks/useRecordForm.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { RecordPicker } from '../../components/picker.jsx';
import { LoadStatus, Loaded, PartlySaved } from '../../components/states.jsx';
import {
  ApplicationForm,
  ApplicationEditForm,
  applicationCreateRequest,
  applicationUpdateRequest,
} from '../../forms/application.forms.js';
import { minorToRupees } from '../../lib/money.js';
import { Button, PageTitle } from '../../components/ui.jsx';
import { Input, FormError } from '../../components/fields.jsx';

/** @param {{ field: (name: 'amount' | 'tenureMonths' | 'purpose') => import('../../components/fields.jsx').FieldProps }} p */
function TermsFields({ field }) {
  return (
    <>
      <Input label="Amount (₹)" inputMode="decimal" {...field('amount')} />
      <Input label="Tenure (months)" type="number" {...field('tenureMonths')} />
      <Input label="Purpose" maxLength={500} {...field('purpose')} />
    </>
  );
}

function NewApplicationForm() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const borrowers = useBorrowerPages(name);
  const products = useProductPages('ACTIVE');
  const { field, choice, submit, error, busy, partlySaved } = useZodForm(ApplicationForm, {
    defaultValues: { borrowerId: '', productId: '', amount: '', tenureMonths: '', purpose: '' },
    onSubmit: (v) => endpoints.applications.create(applicationCreateRequest(v)),
    onSaved: (res) => navigate(`/applications/${res.data.id}`),
  });
  return (
    <form onSubmit={submit} noValidate className="flex max-w-lg flex-col gap-4">
      <PageTitle>New application</PageTitle>
      <FormError error={error} />
      <Input
        label="Find a borrower by name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.preventDefault(); // searching must not send the application
        }}
      />
      <RecordPicker
        label="Borrower"
        name="borrowers"
        result={borrowers.result}
        options={borrowers.records.map((b) => ({ value: b.id, label: `${b.fullName} (${b.panMasked})` }))}
        {...choice('borrowerId')}
      />
      <RecordPicker
        label="Loan product"
        name="loan products"
        result={products.result}
        options={products.records.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
        {...choice('productId')}
      />
      <TermsFields field={field} />
      <PartlySaved
        shown={partlySaved !== undefined}
        record="application"
        to={`/applications/${partlySaved?.answer.data.id}`}
      />
      {!partlySaved && (
        <Button type="submit" disabled={busy}>
          Create application
        </Button>
      )}
    </form>
  );
}

export function ApplicationNewPage() {
  const products = useProductPages('ACTIVE');
  const borrowers = useBorrowerPages('');
  if (!products.result.data || !borrowers.result.data)
    return (
      <>
        <LoadStatus result={products.result} name="loan products" />
        <LoadStatus result={borrowers.result} name="borrowers" />
      </>
    );
  if (products.records.length === 0 || borrowers.records.length === 0)
    return <p>Create a loan product and a borrower first.</p>;
  return <NewApplicationForm />;
}

/** @param {{ a: import('../../api/endpoints.js').LoanApplication, load: () => Promise<import('../../api/endpoints.js').LoanApplication> }} p */
function EditApplicationForm({ a, load }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { field, submit, error, busy, loadLatest, rebase, partlySaved } = useRecordForm(ApplicationEditForm, {
    record: a,
    toValues: (saved) => ({
      amount: minorToRupees(saved.amount.amountMinor),
      tenureMonths: String(saved.tenureMonths),
      purpose: saved.purpose,
    }),
    load,
    onSubmit: (v, base) => endpoints.applications.update(a.id, base.version, applicationUpdateRequest(v)),
    onSaved: async (saved) => {
      await showSaved(qc, keys.application(a.id), saved); // the page it goes to shows what was saved at once
      rebase(saved.data);
      navigate(`/applications/${a.id}`);
    },
  });
  return (
    <form onSubmit={submit} noValidate className="flex max-w-lg flex-col gap-4">
      <PageTitle>Edit application {a.referenceNo}</PageTitle>
      <FormError error={error} onReload={loadLatest} />
      <TermsFields field={field} />
      <PartlySaved shown={partlySaved !== undefined} />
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
