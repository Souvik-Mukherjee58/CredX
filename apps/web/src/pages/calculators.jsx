// EMI and DTI calculators (FR-FIN-01, FR-FIN-02).
import { useRef, useState } from 'react';
import * as endpoints from '../api/endpoints.js';
import { useZodForm } from '../hooks/useZodForm.js';
import { EmiForm, emiRequest, DtiForm, dtiRequest } from '../forms/calculator.forms.js';
import { Button, Table, MoneyText, PageTitle } from '../components/ui.jsx';
import { Input, FormError } from '../components/fields.jsx';

/** @typedef {import('@credx/contracts/responses').EmiResult} EmiResult */

/** @type {import('../components/ui.jsx').Column<EmiResult['schedule'][number]>[]} */
const SCHEDULE_COLUMNS = [
  { key: 'instalmentNo', label: '#' },
  { key: 'instalment', label: 'Instalment', render: (r) => <MoneyText value={r.instalment} /> },
  { key: 'principal', label: 'Principal', render: (r) => <MoneyText value={r.principal} /> },
  { key: 'interest', label: 'Interest', render: (r) => <MoneyText value={r.interest} /> },
  { key: 'closingBalance', label: 'Balance', render: (r) => <MoneyText value={r.closingBalance} /> },
];

/**
 * The result of the numbers on screen: changing one takes it away. @template V @template R
 * @param {(values: V) => Promise<{ data: R }>} run
 */
function useResult(run) {
  /** @type {[R | undefined, (result: R | undefined) => void]} */
  const [result, setResult] = useState();
  const asked = useRef(0);
  const clear = () => {
    asked.current += 1;
    setResult(undefined);
  };
  const calculate = async (/** @type {V} */ values) => {
    clear();
    const mine = asked.current;
    const { data } = await run(values);
    if (asked.current === mine) setResult(data);
  };
  return { result, clear, calculate };
}

function EmiCalculator() {
  const {
    result: emi,
    clear,
    calculate,
  } = useResult((/** @type {import('zod').output<typeof EmiForm>} */ v) =>
    endpoints.calculations.emi(emiRequest(v)),
  );
  const { field, submit, error, busy } = useZodForm(EmiForm, {
    defaultValues: { principal: '', rate: '', tenure: '' },
    apiFields: { annualRate: 'rate', tenureMonths: 'tenure' },
    keepsText: false,
    onSubmit: calculate,
  });
  return (
    <div>
      <h2 className="mb-4 text-xl font-semibold">EMI calculator</h2>
      <form onSubmit={submit} onChange={clear} noValidate className="flex flex-col gap-3">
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
  const {
    result: dti,
    clear,
    calculate,
  } = useResult((/** @type {import('zod').output<typeof DtiForm>} */ v) =>
    endpoints.calculations.dti(dtiRequest(v)),
  );
  const { field, submit, error, busy } = useZodForm(DtiForm, {
    defaultValues: { income: '', obligations: '', emi: '' },
    apiFields: { monthlyIncome: 'income', monthlyObligations: 'obligations', proposedEmi: 'emi' },
    keepsText: false,
    onSubmit: calculate,
  });
  return (
    <div>
      <h2 className="mb-4 text-xl font-semibold">DTI calculator</h2>
      <form onSubmit={submit} onChange={clear} noValidate className="flex flex-col gap-3">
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
