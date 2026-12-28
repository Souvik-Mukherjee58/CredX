// Create, edit and delete a borrower (FR-BOR-01, FR-BOR-03).
import { useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys, latestOf, useBorrower } from '../../hooks/queries.js';
import { useZodForm } from '../../hooks/useZodForm.js';
import { showSaved } from '../../hooks/saved.js';
import { useRecordForm } from '../../hooks/useRecordForm.js';
import { useAction } from '../../hooks/useAction.js';
import { usePanel } from '../../hooks/usePanel.js';
import {
  borrowerFormIn,
  borrowerEditFormIn,
  BORROWER_FIELDS,
  borrowerCreateRequest,
  borrowerUpdateRequest,
} from '../../forms/borrower.forms.js';
import { useTimeZone } from '../../session.jsx';
import { Loaded, PartlySaved } from '../../components/states.jsx';
import { optionsOf } from '../../lib/labels.js';
import { minorToRupees } from '../../lib/money.js';
import { Button, PageTitle } from '../../components/ui.jsx';
import { Input, Select, FormError } from '../../components/fields.jsx';

const EMPLOYMENT = optionsOf('EmploymentType');

/** @param {{ field: (name: 'fullName' | 'dateOfBirth' | 'employmentType' | 'income') => import('../../components/fields.jsx').FieldProps }} p */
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
  const timeZone = useTimeZone();
  const { field, submit, error, busy, partlySaved } = useZodForm(borrowerFormIn(timeZone), {
    defaultValues: {
      fullName: '',
      dateOfBirth: '',
      pan: '',
      phone: '',
      employmentType: 'SALARIED',
      income: '',
    },
    apiFields: BORROWER_FIELDS,
    onSubmit: (v) => endpoints.borrowers.create(borrowerCreateRequest(v)),
    onSaved: (res) => navigate(`/borrowers/${res.data.id}`),
  });
  return (
    <form onSubmit={submit} noValidate className="flex max-w-lg flex-col gap-4">
      <PageTitle>New borrower</PageTitle>
      <FormError error={error} />
      <SharedFields field={field} />
      <Input label="PAN" hint="Ten characters, for example ABCDE1234F." {...field('pan')} />
      <Input label="Mobile phone" hint="E.164, for example +910000000000." {...field('phone')} />
      <PartlySaved
        shown={partlySaved !== undefined}
        record="borrower"
        to={`/borrowers/${partlySaved?.answer.data.id}`}
      />
      {!partlySaved && (
        <Button type="submit" disabled={busy}>
          Create borrower
        </Button>
      )}
    </form>
  );
}

/** @param {{ d: import('../../api/endpoints.js').Borrower, load: () => Promise<import('../../api/endpoints.js').Borrower> }} p */
function EditForm({ d, load }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const panel = usePanel();
  const timeZone = useTimeZone();
  const save = useRecordForm(borrowerEditFormIn(timeZone, d.dateOfBirth), {
    record: d,
    toValues: (b) => ({
      fullName: b.fullName,
      dateOfBirth: b.dateOfBirth,
      employmentType: b.employmentType,
      income: b.declaredMonthlyIncome ? minorToRupees(b.declaredMonthlyIncome.amountMinor) : '',
    }),
    load,
    apiFields: BORROWER_FIELDS,
    onSubmit: (v, base) => endpoints.borrowers.update(d.id, base.version, borrowerUpdateRequest(v)),
    panel,
    onSaved: async (saved) => {
      await showSaved(qc, keys.borrower(d.id, false), saved); // the page it goes to shows what was saved at once
      save.rebase(saved.data);
      navigate(`/borrowers/${d.id}`);
    },
  });
  const remove = useAction(
    async () => {
      await endpoints.borrowers.remove(d.id, d.version);
    },
    {
      confirm: () => `Delete ${d.fullName}? This cannot be undone.`,
      panel,
      onDone: () => {
        save.markSaved();
        navigate('/borrowers');
      },
    },
  );
  return (
    <section className="max-w-lg">
      <PageTitle>Edit borrower</PageTitle>
      <form onSubmit={save.submit} noValidate className="flex flex-col gap-4">
        <FormError error={panel.error} onReload={save.loadLatest} />
        <SharedFields field={save.field} />
        <PartlySaved shown={save.partlySaved !== undefined} />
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
  return (
    <Loaded result={b} name="borrower">
      {(body) => <EditForm d={body.data} load={() => latestOf(b)} />}
    </Loaded>
  );
}
