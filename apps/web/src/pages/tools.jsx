// Dashboard (FR-RPT-01) and EMI/DTI calculators (FR-FIN-01, FR-FIN-02).
import { useState } from 'react';
import * as endpoints from '../api/endpoints.js';
import { useDashboard } from '../hooks/queries.js';
import { useZodForm } from '../hooks/useZodForm.js';
import { EmiForm, emiRequest, DtiForm, dtiRequest } from '../forms/calculator.forms.js';
import { Loaded } from '../components/states.jsx';
import { Button, Input, Table, MoneyText, FormError, PageTitle } from '../components/ui.jsx';

/** @param {{ label: string, value: number }} p */
function Stat({ label, value }) {
  return (
    <div className="rounded bg-white p-4 shadow-sm">
      <p className="text-sm text-slate-700">{label}</p>
      <p className="text-3xl font-semibold">{value}</p>
    </div>
  );
}

export function DashboardPage() {
  const summary = useDashboard();
  return (
    <section>
      <PageTitle>Dashboard</PageTitle>
      <Loaded result={summary} name="summary">
        {({ data }) => (
          <div className="grid gap-4 md:grid-cols-4">
            <Stat label="Borrowers" value={data.borrowersTotal} />
            {Object.entries(data.applicationsByStatus).map(([status, n]) => (
              <Stat key={status} label={`Applications ${status}`} value={n} />
            ))}
          </div>
        )}
      </Loaded>
    </section>
  );
}

/** @typedef {import('@credx/contracts/responses').EmiResult} EmiResult */
/** @typedef {import('@credx/contracts/responses').DtiResult} DtiResult */

/** @type {import('../components/ui.jsx').Column<EmiResult['schedule'][number]>[]} */
const SCHEDULE_COLUMNS = [
  { key: 'instalmentNo', label: '#' },
  { key: 'instalment', label: 'Instalment', render: (r) => <MoneyText value={r.instalment} /> },
  { key: 'principal', label: 'Principal', render: (r) => <MoneyText value={r.principal} /> },
  { key: 'interest', label: 'Interest', render: (r) => <MoneyText value={r.interest} /> },
  { key: 'closingBalance', label: 'Balance', render: (r) => <MoneyText value={r.closingBalance} /> },
];

function EmiCalculator() {
  /** @type {[EmiResult | undefined, (emi: EmiResult) => void]} */
  const [emi, setEmi] = useState();
  const { field, submit, error } = useZodForm(EmiForm, {
    defaultValues: { principal: '', rate: '', tenure: '' },
    keepsText: false,
    onSubmit: async (v) => setEmi((await endpoints.calculations.emi(emiRequest(v))).data),
  });
  return (
    <div>
      <PageTitle>EMI calculator</PageTitle>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <FormError error={error} />
        <Input label="Principal (₹)" inputMode="decimal" {...field('principal')} />
        <Input label="Annual rate (%)" inputMode="decimal" {...field('rate')} />
        <Input label="Tenure (months)" type="number" {...field('tenure')} />
        <Button type="submit">Calculate EMI</Button>
      </form>
      {emi && (
        <div className="mt-4" role="status">
          <p>
            EMI{' '}
            <strong>
              <MoneyText value={emi.emi} />
            </strong>
            ; total interest <MoneyText value={emi.totalInterest} />; total payable{' '}
            <MoneyText value={emi.totalPayable} />.
          </p>
          <Table
            caption="Amortization schedule"
            columns={SCHEDULE_COLUMNS}
            rows={emi.schedule}
            rowKey={(r) => r.instalmentNo}
          />
        </div>
      )}
    </div>
  );
}

function DtiCalculator() {
  /** @type {[DtiResult | undefined, (dti: DtiResult) => void]} */
  const [dti, setDti] = useState();
  const { field, submit, error } = useZodForm(DtiForm, {
    defaultValues: { income: '', obligations: '', emi: '' },
    keepsText: false,
    onSubmit: async (v) => setDti((await endpoints.calculations.dti(dtiRequest(v))).data),
  });
  return (
    <div>
      <PageTitle>DTI calculator</PageTitle>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <FormError error={error} />
        <Input label="Monthly income (₹)" inputMode="decimal" {...field('income')} />
        <Input label="Existing monthly obligations (₹)" inputMode="decimal" {...field('obligations')} />
        <Input label="Proposed EMI (₹)" inputMode="decimal" {...field('emi')} />
        <Button type="submit">Calculate DTI</Button>
      </form>
      {dti && (
        <p className="mt-4" role="status">
          DTI <strong>{dti.dti}</strong>
          {dti.capped ? ' (capped)' : ''}
        </p>
      )}
    </div>
  );
}

export function CalculatorsPage() {
  return (
    <section className="grid gap-8 lg:grid-cols-2">
      <EmiCalculator />
      <DtiCalculator />
    </section>
  );
}
