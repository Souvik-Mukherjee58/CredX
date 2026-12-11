// Dashboard (FR-RPT-01) and EMI/DTI calculators (FR-FIN-01, FR-FIN-02).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { useSubmit } from '../lib/forms.js';
import { rupeesToMinor, percentToRate } from '../lib/money.js';
import { Button, Input, Table, MoneyText, FormError, PageTitle } from '../components/ui.jsx';

export function DashboardPage() {
  const summary = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/dashboard/summary') });
  const s = summary.data?.data;
  return (
    <section>
      <PageTitle>Dashboard</PageTitle>
      <FormError error={summary.error} />
      {s && (
        <div className="grid gap-4 md:grid-cols-4">
          <div className="rounded bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-700">Borrowers</p>
            <p className="text-3xl font-semibold">{s.borrowersTotal}</p>
          </div>
          {Object.entries(s.applicationsByStatus).map(([status, n]) => (
            <div key={status} className="rounded bg-white p-4 shadow-sm">
              <p className="text-sm text-slate-700">Applications {status}</p>
              <p className="text-3xl font-semibold">{n}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const inr = (rupees) => {
  const minor = rupeesToMinor(rupees);
  if (!minor) throw new Error('Enter rupee amounts such as 500000 or 5,00,000.50.');
  return { amountMinor: minor, currency: 'INR' };
};

export function CalculatorsPage() {
  const [emi, setEmi] = useState(null);
  const [dti, setDti] = useState(null);
  const emiForm = useSubmit(async (v) => {
    const annualRate = percentToRate(v.rate);
    if (!annualRate) throw new Error('Enter the annual rate as a percentage, for example 14.5.');
    setEmi(
      (
        await api('/calculations/emi', {
          method: 'POST',
          body: { principal: inr(v.principal), annualRate, tenureMonths: Number.parseInt(v.tenure, 10) },
        })
      ).data,
    );
  });
  const dtiForm = useSubmit(async (v) => {
    const body = {
      monthlyIncome: inr(v.income),
      monthlyObligations: inr(v.obligations || '0'),
      ...(v.emi ? { proposedEmi: inr(v.emi) } : {}),
    };
    setDti((await api('/calculations/dti', { method: 'POST', body })).data);
  });
  return (
    <section className="grid gap-8 lg:grid-cols-2">
      <div>
        <PageTitle>EMI calculator</PageTitle>
        <form onSubmit={emiForm.onSubmit} className="flex flex-col gap-3">
          <FormError error={emiForm.error} />
          <Input label="Principal (₹)" name="principal" required />
          <Input label="Annual rate (%)" name="rate" required />
          <Input label="Tenure (months)" name="tenure" type="number" min="1" max="600" required />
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
              columns={[
                { key: 'instalmentNo', label: '#' },
                { key: 'instalment', label: 'Instalment', render: (r) => <MoneyText value={r.instalment} /> },
                { key: 'principal', label: 'Principal', render: (r) => <MoneyText value={r.principal} /> },
                { key: 'interest', label: 'Interest', render: (r) => <MoneyText value={r.interest} /> },
                {
                  key: 'closingBalance',
                  label: 'Balance',
                  render: (r) => <MoneyText value={r.closingBalance} />,
                },
              ]}
              rows={emi.schedule}
              rowKey={(r) => r.instalmentNo}
            />
          </div>
        )}
      </div>
      <div>
        <PageTitle>DTI calculator</PageTitle>
        <form onSubmit={dtiForm.onSubmit} className="flex flex-col gap-3">
          <FormError error={dtiForm.error} />
          <Input label="Monthly income (₹)" name="income" required />
          <Input label="Existing monthly obligations (₹)" name="obligations" />
          <Input label="Proposed EMI (₹)" name="emi" />
          <Button type="submit">Calculate DTI</Button>
        </form>
        {dti && (
          <p className="mt-4" role="status">
            DTI <strong>{dti.dti}</strong>
            {dti.capped ? ' (capped)' : ''}
          </p>
        )}
      </div>
    </section>
  );
}
