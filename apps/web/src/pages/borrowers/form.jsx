// Create, edit and delete a borrower (FR-BOR-01, FR-BOR-03).
import { useNavigate, useParams } from 'react-router';
import * as endpoints from '../../api/endpoints.js';
import { useBorrower } from '../../hooks/queries.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { useAction } from '../../hooks/useAction.js';
import {
  BorrowerForm,
  BorrowerEditForm,
  borrowerCreateRequest,
  borrowerUpdateRequest,
} from '../../forms/borrower.forms.js';
import { minorToRupees } from '../../lib/money.js';
import { Button, Input, Select, FormError, PageTitle } from '../../components/ui.jsx';

const EMPLOYMENT = ['SALARIED', 'SELF_EMPLOYED', 'UNEMPLOYED', 'RETIRED', 'OTHER'].map((v) => ({
  value: v,
  label: v.replace('_', ' '),
}));

/** @param {{ field: (name: string) => Record<string, unknown> }} p */
function SharedFields({ field }) {
  return (
    <>
      <Input label="Full name" {...field('fullName')} />
      <Input label="Date of birth" type="date" {...field('dateOfBirth')} />
      <Select label="Employment" options={EMPLOYMENT} {...field('employmentType')} />
      <Input label="Declared monthly income (₹)" inputMode="decimal" {...field('income')} />
    </>
  );
}

export function BorrowerNewPage() {
  const navigate = useNavigate();
  const { field, submit, error, busy } = useZodForm(BorrowerForm, {
    defaultValues: {
      fullName: '',
      dateOfBirth: '',
      pan: '',
      phone: '',
      employmentType: 'SALARIED',
      income: '',
    },
    onSubmit: async (v) => {
      const res = await endpoints.borrowers.create(borrowerCreateRequest(v));
      navigate(`/borrowers/${res.data.id}`);
    },
  });
  return (
    <form onSubmit={submit} noValidate className="flex max-w-lg flex-col gap-4">
      <PageTitle>New borrower</PageTitle>
      <FormError error={error} />
      <SharedFields field={field} />
      <Input label="PAN" hint="Ten characters, for example ABCDE1234F." {...field('pan')} />
      <Input label="Mobile phone" hint="E.164, for example +919000000000." {...field('phone')} />
      <Button type="submit" disabled={busy}>
        Create borrower
      </Button>
    </form>
  );
}

/** @param {{ d: { id: string, version: number, fullName: string, dateOfBirth: string, employmentType: string, declaredMonthlyIncome: { amountMinor: string } | null } }} p */
function EditForm({ d }) {
  const navigate = useNavigate();
  const save = useZodForm(BorrowerEditForm, {
    defaultValues: {
      fullName: d.fullName,
      dateOfBirth: d.dateOfBirth,
      employmentType: d.employmentType,
      income: d.declaredMonthlyIncome ? minorToRupees(d.declaredMonthlyIncome.amountMinor) : '',
    },
    onSubmit: async (v) => {
      await endpoints.borrowers.update(d.id, d.version, borrowerUpdateRequest(v));
      navigate(`/borrowers/${d.id}`);
    },
  });
  const remove = useAction(async () => {
    await endpoints.borrowers.remove(d.id, d.version);
    navigate('/borrowers');
  });
  return (
    <section className="max-w-lg">
      <PageTitle>Edit borrower</PageTitle>
      <form onSubmit={save.submit} noValidate className="flex flex-col gap-4">
        <FormError error={save.error ?? remove.error} />
        <SharedFields field={save.field} />
        <Button type="submit" disabled={save.busy}>
          Save
        </Button>
      </form>
      <Button className="mt-8" variant="danger" disabled={remove.busy} onClick={() => remove.run()}>
        Delete borrower
      </Button>
    </section>
  );
}

export function BorrowerEditPage() {
  const { id = '' } = useParams();
  const b = useBorrower(id, false);
  const d = b.data?.data;
  if (!d) return b.error ? <FormError error={b.error} /> : <p>Loading…</p>;
  return <EditForm d={d} />;
}
