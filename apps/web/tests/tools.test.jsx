// Dashboard and calculators (FR-RPT-01, FR-FIN-01, FR-FIN-02).
import { screen } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { capture } from './msw.js';
import * as f from './fixtures.js';

const inr = (/** @type {string} */ amountMinor) => ({ amountMinor, currency: 'INR' });

describe('DashboardPage', () => {
  it('shows the borrower total and one tile per application status', async () => {
    renderAt('/');
    await heading('Dashboard');
    expect(await screen.findByText('Applications: Draft')).toBeInTheDocument();
    expect(screen.getByText('Borrowers', { selector: 'p' }).nextSibling).toHaveTextContent('3');
  });

  it('navigation lists only what the role may open', async () => {
    renderAt('/', { role: 'AUDITOR' });
    await heading('Dashboard');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('Borrowers');
    expect(nav).not.toHaveTextContent('Calculators');
  });
});

describe('CalculatorsPage', () => {
  it('posts an EMI request in minor units and a 6-place rate, and shows the schedule', async () => {
    const result = {
      emi: inr('1000'),
      totalInterest: inr('200'),
      totalPayable: inr('2000'),
      schedule: [
        {
          instalmentNo: 1,
          instalment: inr('1000'),
          principal: inr('900'),
          interest: inr('100'),
          closingBalance: inr('900'),
        },
      ],
      roundingPolicy: 'HALF_EVEN',
    };
    const calls = capture('post', '/calculations/emi', { body: f.envelope(result) });
    const { user } = renderAt('/tools/calculators');
    await heading('EMI calculator');
    await user.type(screen.getByLabelText('Principal (₹)'), '5,00,000.50');
    await user.type(screen.getByLabelText('Annual rate (%)'), '14.5');
    await user.type(screen.getByLabelText('Tenure (months)'), '36');
    await user.click(screen.getByRole('button', { name: 'Calculate EMI' }));
    expect(await screen.findByRole('table', { name: 'Amortization schedule' })).toBeInTheDocument();
    expect(calls[0].body).toEqual({ principal: inr('50000050'), annualRate: '0.145000', tenureMonths: 36 });
  });

  it('rejects a malformed amount before calling the API', async () => {
    const calls = capture('post', '/calculations/emi');
    const { user } = renderAt('/tools/calculators');
    await heading('EMI calculator');
    await user.type(screen.getByLabelText('Principal (₹)'), '12.345');
    await user.type(screen.getByLabelText('Annual rate (%)'), 'abc');
    await user.type(screen.getByLabelText('Tenure (months)'), '0');
    await user.click(screen.getByRole('button', { name: 'Calculate EMI' }));
    expect(await screen.findByText(/Enter a rupee amount/)).toBeInTheDocument();
    expect(screen.getByText(/Enter a percentage/)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('posts a DTI request with zero obligations when left empty, and shows the capped flag', async () => {
    const calls = capture('post', '/calculations/dti', {
      body: f.envelope({ dti: '1000.0000', capped: true }),
    });
    const { user } = renderAt('/tools/calculators');
    await heading('DTI calculator');
    await user.type(screen.getByLabelText('Monthly income (₹)'), '1');
    await user.type(screen.getByLabelText('Proposed EMI (₹)'), '5000');
    await user.click(screen.getByRole('button', { name: 'Calculate DTI' }));
    expect(await screen.findByText('(capped)', { exact: false })).toBeInTheDocument();
    expect(calls[0].body).toEqual({
      monthlyIncome: inr('100'),
      monthlyObligations: inr('0'),
      proposedEmi: inr('500000'),
    });
  });
});
