// Organization, users and products pages (FR-ORG-02, FR-IAM-05, FR-IAM-07, FR-IAM-12, FR-PRD-01).
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { renderAt, heading } from './render.jsx';
import { capture, server } from './msw.js';
import * as f from './fixtures.js';

describe('OrganizationPage', () => {
  it('saves the name with If-Match; an empty legal name is sent as none', async () => {
    const calls = capture('patch', '/organizations/current', { body: f.envelope(f.organization) });
    const { user } = renderAt('/settings/organization');
    await heading('Organization');
    const name = await screen.findByLabelText('Display name');
    await user.clear(name);
    await user.type(name, 'Example Lender Two');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].headers.get('if-match')).toBe('"2"');
    expect(calls[0].body).toEqual({ name: 'Example Lender Two', legalName: null });
  });

  it('is read-only for a role without org:update', async () => {
    renderAt('/settings/organization', { role: 'AUDITOR' });
    await heading('Organization');
    expect(await screen.findByLabelText('Display name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });
});

describe('UsersPage', () => {
  it('invites with a role and shows the one-time link', async () => {
    const calls = capture('post', '/auth/invitations', {
      status: 201,
      body: f.envelope({ acceptUrl: 'http://localhost/invitations/accept#token=synthetic' }),
    });
    const { user } = renderAt('/settings/users');
    await heading('Users');
    await user.type(screen.getByLabelText('Email to invite'), 'new.analyst@example.com');
    await user.selectOptions(screen.getByLabelText('Role'), 'UNDERWRITER');
    await user.click(screen.getByRole('button', { name: 'Invite' }));
    expect(await screen.findByText(/one-time link/)).toHaveTextContent('#token=synthetic');
    expect(calls[0].body).toEqual({ email: 'new.analyst@example.com', role: 'UNDERWRITER' });
  });

  it('changes a role and deactivates a member, each with the member version', async () => {
    const role = capture('patch', `/users/${f.MEMBER_ID}/role`, { body: f.envelope(f.member()) });
    const deact = capture('post', `/users/${f.MEMBER_ID}/deactivate`, {
      body: f.envelope(f.member('DEACTIVATED')),
    });
    const { user } = renderAt('/settings/users');
    await heading('Users');
    await user.selectOptions(await screen.findByLabelText('New role for Ravi Example'), 'AUDITOR');
    await user.click(screen.getByRole('button', { name: 'Change role' }));
    await waitFor(() => expect(role).toHaveLength(1));
    expect(role[0].body).toEqual({ role: 'AUDITOR' });
    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(deact).toHaveLength(1));
    expect(deact[0].headers.get('if-match')).toBe('"3"');
  });

  it('reactivates a deactivated member and shows the API refusal', async () => {
    server.use(http.get(`${f.BASE}/users`, () => HttpResponse.json(f.page([f.member('DEACTIVATED')]))));
    capture('post', `/users/${f.MEMBER_ID}/reactivate`, {
      status: 403,
      body: f.apiError('FORBIDDEN', 'Your role cannot manage a member with this role.'),
    });
    const { user } = renderAt('/settings/users');
    await heading('Users');
    await user.click(await screen.findByRole('button', { name: 'Reactivate Ravi Example' }));
    expect(await screen.findByText('Your role cannot manage a member with this role.')).toBeInTheDocument();
  });
});

describe('ProductsPage', () => {
  it('creates a product with minor-unit bounds and 6-place rates', async () => {
    const calls = capture('post', '/loan-products', { status: 201, body: f.envelope(f.product) });
    const { user } = renderAt('/products');
    await heading('Loan products');
    expect(await screen.findByRole('cell', { name: 'PL-1' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Code'), 'pl-2');
    await user.type(screen.getByLabelText('Name', { exact: true }), 'Personal loan');
    await user.type(screen.getByLabelText('Minimum amount (₹)'), '10000');
    await user.type(screen.getByLabelText('Maximum amount (₹)'), '1000000');
    await user.type(screen.getByLabelText('Minimum tenure (months)'), '6');
    await user.type(screen.getByLabelText('Maximum tenure (months)'), '60');
    await user.type(screen.getByLabelText('Minimum annual rate (%)'), '10');
    await user.type(screen.getByLabelText('Maximum annual rate (%)'), '24.25');
    await user.click(screen.getByRole('button', { name: 'Create product' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({
      code: 'PL-2',
      name: 'Personal loan',
      minAmount: { amountMinor: '1000000', currency: 'INR' },
      maxAmount: { amountMinor: '100000000', currency: 'INR' },
      minTenureMonths: 6,
      maxTenureMonths: 60,
      minAnnualRate: '0.100000',
      maxAnnualRate: '0.242500',
      eligibleBorrowerTypes: ['INDIVIDUAL'],
    });
    await waitFor(() => expect(screen.getByLabelText('Code')).toHaveValue(''));
  });

  it('creates a product with a maker approval limit', async () => {
    const calls = capture('post', '/loan-products', { status: 201, body: f.envelope(f.product) });
    const { user } = renderAt('/products');
    await heading('Loan products');
    await user.type(screen.getByLabelText('Code'), 'pl-3');
    await user.type(screen.getByLabelText('Name', { exact: true }), 'Personal loan');
    await user.type(screen.getByLabelText('Minimum amount (₹)'), '10000');
    await user.type(screen.getByLabelText('Maximum amount (₹)'), '1000000');
    await user.type(screen.getByLabelText('Minimum tenure (months)'), '6');
    await user.type(screen.getByLabelText('Maximum tenure (months)'), '60');
    await user.type(screen.getByLabelText('Minimum annual rate (%)'), '10');
    await user.type(screen.getByLabelText('Maximum annual rate (%)'), '24');
    await user.type(screen.getByLabelText('Maker approval limit (₹)'), '5,00,000');
    await user.click(screen.getByRole('button', { name: 'Create product' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body.makerApprovalLimit).toEqual({ amountMinor: '50000000', currency: 'INR' });
  });

  it('warns about a product with no maker approval limit and shows a set one', async () => {
    server.use(
      http.get(`${f.BASE}/loan-products`, () =>
        HttpResponse.json(
          f.page([
            f.product,
            {
              ...f.product,
              id: f.MEMBER_ID,
              code: 'PL-9',
              makerApprovalLimit: { amountMinor: '50000000', currency: 'INR' },
            },
          ]),
        ),
      ),
    );
    renderAt('/products', { role: 'CREDIT_ANALYST' });
    await heading('Loan products');
    const plain = (await screen.findByRole('cell', { name: 'PL-1' })).closest('tr');
    expect(
      within(/** @type {HTMLElement} */ (plain)).getByText(/No limit: a maker approves any amount alone/),
    ).toBeInTheDocument();
    const limited = screen.getByRole('cell', { name: 'PL-9' }).closest('tr');
    expect(within(/** @type {HTMLElement} */ (limited)).queryByText(/No limit/)).not.toBeInTheDocument();
    expect(within(/** @type {HTMLElement} */ (limited)).getByText(/5,00,000/)).toBeInTheDocument();
  });

  it('sets and removes the limit of an existing product with If-Match', async () => {
    const limited = { ...f.product, makerApprovalLimit: { amountMinor: '100', currency: 'INR' } };
    server.use(http.get(`${f.BASE}/loan-products`, () => HttpResponse.json(f.page([limited]))));
    const calls = capture('patch', '/loan-products/:id', { body: f.envelope(f.product) });
    const { user } = renderAt('/products');
    await heading('Loan products');
    const editor = await screen.findByRole('region', { name: 'Maker approval limit' });
    await within(editor).findByRole('option', { name: 'PL-1 Personal loan' });
    await user.selectOptions(within(editor).getByLabelText('Product'), f.PRODUCT_ID);
    await user.type(within(editor).getByLabelText('Limit (₹)'), '250000');
    await user.click(within(editor).getByRole('button', { name: 'Save limit' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({ makerApprovalLimit: { amountMinor: '25000000', currency: 'INR' } });
    expect(calls[0].headers.get('if-match')).toBe('"1"');
    await user.click(within(editor).getByRole('button', { name: 'Remove limit' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].body).toEqual({ makerApprovalLimit: null });
  });

  it('hides the create form from a read-only role', async () => {
    renderAt('/products', { role: 'CREDIT_ANALYST' });
    await heading('Loan products');
    expect(screen.queryByRole('button', { name: 'Create product' })).not.toBeInTheDocument();
  });
});

describe('typing while a product is on its way to the server', () => {
  it('says that the product was created without it', async () => {
    /** @type {() => void} */
    let answer = () => undefined;
    /** @type {Record<string, unknown>[]} */
    const sent = [];
    server.use(
      http.post(`${f.BASE}/loan-products`, async ({ request }) => {
        sent.push(/** @type {Record<string, unknown>} */ (await request.json()));
        await new Promise((r) => {
          answer = () => r(undefined);
        });
        return HttpResponse.json(f.envelope(f.product), { status: 201 });
      }),
    );
    const { user } = renderAt('/products');
    await heading('Loan products');
    for (const [label, text] of [
      ['Code', 'PL-9'],
      ['Name', 'Personal'],
      ['Minimum amount (₹)', '100'],
      ['Maximum amount (₹)', '200'],
      ['Minimum tenure (months)', '6'],
      ['Maximum tenure (months)', '12'],
      ['Minimum annual rate (%)', '10'],
      ['Maximum annual rate (%)', '12'],
    ])
      await user.type(screen.getByLabelText(label), text);
    await user.click(screen.getByRole('button', { name: 'Create product' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    await user.type(screen.getByLabelText('Maker approval limit (₹)'), '150');
    answer();
    expect(await screen.findByText(/without what you typed after you sent it/)).toBeInTheDocument();
    expect(sent[0]).not.toHaveProperty('makerApprovalLimit');
    expect(screen.getByLabelText('Maker approval limit (₹)')).toHaveValue('150');
  });
});
