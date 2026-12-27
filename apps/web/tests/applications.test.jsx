// Application pages (FR-APP-01 to FR-APP-04; G1-4 to G1-7).
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { renderAt, heading } from './render.jsx';
import { capture, server } from './msw.js';
import * as f from './fixtures.js';

describe('ApplicationsPage', () => {
  it('lists applications and filters by status', async () => {
    /** @type {string[]} */
    const urls = [];
    server.use(
      http.get(`${f.BASE}/loan-applications`, ({ request }) => {
        urls.push(request.url);
        return HttpResponse.json(f.page([f.application()]));
      }),
    );
    const { user } = renderAt('/applications');
    await heading('Applications');
    expect(await screen.findByRole('link', { name: 'APP-202612-TESTREF1' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Status'), 'SUBMITTED');
    await waitFor(() => expect(urls.at(-1)).toContain('status=SUBMITTED'));
  });
});

describe('ApplicationNewPage', () => {
  it('creates an application from the chosen borrower and product', async () => {
    const calls = capture('post', '/loan-applications', { status: 201, body: f.envelope(f.application()) });
    const { user } = renderAt('/applications/new');
    await heading('New application');
    await user.selectOptions(screen.getByLabelText('Borrower'), f.BORROWER_ID);
    await user.selectOptions(screen.getByLabelText('Loan product'), f.PRODUCT_ID);
    await user.type(screen.getByLabelText('Amount (₹)'), '500000');
    await user.type(screen.getByLabelText('Tenure (months)'), '36');
    await user.type(screen.getByLabelText('Purpose'), 'Home renovation');
    await user.click(screen.getByRole('button', { name: 'Create application' }));
    await heading(/^Application APP-/);
    expect(calls[0].body).toEqual({
      borrowerId: f.BORROWER_ID,
      productId: f.PRODUCT_ID,
      amount: { amountMinor: '50000000', currency: 'INR' },
      tenureMonths: 36,
      purpose: 'Home renovation',
    });
  });

  it('asks for a product and a borrower first when there are none', async () => {
    server.use(http.get(`${f.BASE}/loan-products`, () => HttpResponse.json(f.page([]))));
    renderAt('/applications/new');
    expect(await screen.findByText('Create a loan product and a borrower first.')).toBeInTheDocument();
  });

  it('rejects a tenure outside 1 to 600 months', async () => {
    const calls = capture('post', '/loan-applications');
    const { user } = renderAt('/applications/new');
    await heading('New application');
    await user.type(screen.getByLabelText('Amount (₹)'), '500000');
    await user.type(screen.getByLabelText('Tenure (months)'), '601');
    await user.type(screen.getByLabelText('Purpose'), 'Home renovation');
    await user.click(screen.getByRole('button', { name: 'Create application' }));
    expect(await screen.findByLabelText('Tenure (months)')).toHaveAttribute('aria-invalid', 'true');
    expect(calls).toHaveLength(0);
  });
});

describe('ApplicationDetailPage', () => {
  it('submits with If-Match', async () => {
    const calls = capture('post', `/loan-applications/${f.APP_ID}/actions/submit`, {
      body: f.envelope(f.application('SUBMITTED')),
    });
    const { user } = renderAt(`/applications/${f.APP_ID}`);
    await heading(/^Application APP-/);
    expect(await screen.findByRole('table', { name: 'State history' })).toHaveTextContent('Created');
    await user.click(screen.getByRole('button', { name: 'Submit application' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].headers.get('if-match')).toBe('"1"');
  });

  it('requires a reason to withdraw, then sends it', async () => {
    const calls = capture('post', `/loan-applications/${f.APP_ID}/actions/withdraw`, {
      body: f.envelope(f.application('WITHDRAWN')),
    });
    const { user } = renderAt(`/applications/${f.APP_ID}`);
    await heading(/^Application APP-/);
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    expect(await screen.findByText('A reason is required')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Reason for withdrawal'), 'Borrower postponed');
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({ reason: 'Borrower postponed' });
  });

  it('shows the API conflict when someone else changed the application', async () => {
    capture('post', `/loan-applications/${f.APP_ID}/actions/submit`, {
      status: 409,
      body: f.apiError('VERSION_MISMATCH', 'The resource was changed by someone else; reload and retry.'),
    });
    const { user } = renderAt(`/applications/${f.APP_ID}`);
    await heading(/^Application APP-/);
    await user.click(screen.getByRole('button', { name: 'Submit application' }));
    expect(await screen.findByText(/This has changed since you opened it/)).toBeInTheDocument();
  });

  it('offers no actions to a role without applications:submit', async () => {
    renderAt(`/applications/${f.APP_ID}`, { role: 'AUDITOR' });
    await heading(/^Application APP-/);
    expect(screen.queryByRole('button', { name: 'Submit application' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
  });
});

describe('ApplicationEditPage', () => {
  it('saves new terms with If-Match', async () => {
    const calls = capture('patch', `/loan-applications/${f.APP_ID}`, { body: f.envelope(f.application()) });
    const { user } = renderAt(`/applications/${f.APP_ID}/edit`);
    await heading(/^Edit application/);
    const amount = screen.getByLabelText('Amount (₹)');
    expect(amount).toHaveValue('500000.00');
    await user.clear(amount);
    await user.type(amount, '600000');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await heading(/^Application APP-/);
    expect(calls[0].headers.get('if-match')).toBe('"1"');
    expect(calls[0].body).toEqual({
      amount: { amountMinor: '60000000', currency: 'INR' },
      tenureMonths: 36,
      purpose: 'Home renovation',
    });
  });
});
