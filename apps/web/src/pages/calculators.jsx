// EMI and DTI calculators (FR-FIN-01, FR-FIN-02).
import { useState } from 'react';
import * as endpoints from '../api/endpoints.js';
import { useZodForm } from '../hooks/useZodForm.js';
import { EmiForm, emiRequest, DtiForm, dtiRequest } from '../forms/calculator.forms.js';
import { Button, Table, MoneyText, PageTitle } from '../components/ui.jsx';
import { Input, FormError } from '../components/fields.jsx';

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
  const { field, submit, error, busy } = useZodForm(EmiForm, {
    defaultValues: { principal: '', rate: '', tenure: '' },
    apiFields: { annualRate: 'rate', tenureMonths: 'tenure' },
    keepsText: false,
    onSubmit: async (v) => setEmi((await endpoints.calculations.emi(emiRequest(v))).data),
  });
  return (
    <div>
      <h2 className="mb-4 text-xl font-semibold">EMI calculator</h2>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <FormError error={error} />
        <Input label="Principal (₹)" inputMode="decimal" {...field('principal')} />
        <Input label="Annual rate (%)" inputMode="decimal" {...field('rate')} />
        <Input label="Tenure (months)" type="number" {...field('tenure')} />
        <Button type="submit" disabled={busy}>
          Calculate EMI
        </Button>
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
  const { field, submit, error, busy } = useZodForm(DtiForm, {
    defaultValues: { income: '', obligations: '', emi: '' },
    apiFields: { monthlyIncome: 'income', monthlyObligations: 'obligations', proposedEmi: 'emi' },
    keepsText: false,
    onSubmit: async (v) => setDti((await endpoints.calculations.dti(dtiRequest(v))).data),
  });
  return (
    <div>
      <h2 className="mb-4 text-xl font-semibold">DTI calculator</h2>
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <FormError error={error} />
        <Input label="Monthly income (₹)" inputMode="decimal" {...field('income')} />
        <Input label="Existing monthly obligations (₹)" inputMode="decimal" {...field('obligations')} />
        <Input label="Proposed EMI (₹)" inputMode="decimal" {...field('emi')} />
        <Button type="submit" disabled={busy}>
          Calculate DTI
        </Button>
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
    <section>
      <PageTitle>Calculators</PageTitle>
      <div className="grid gap-8 lg:grid-cols-2">
        <EmiCalculator />
        <DtiCalculator />
      </div>
    </section>
  );
}
