// Every record can be chosen, however long the list is (A4).
import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { capture, server } from './msw.js';
import * as f from './fixtures.js';

const id = (/** @type {number} */ n) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** Serves `records` page by page as the API does, with `pageSize` as the largest page. */
function paged(path, records, pageSize) {
  server.use(
    http.get(`${f.BASE}${path}`, ({ request }) => {
      const params = new URL(request.url).searchParams;
      const from = Number(params.get('cursor') ?? 0);
      const limit = Math.min(Number(params.get('limit') ?? pageSize), pageSize);
      const q = params.get('q') ?? '';
      const match = records.filter((r) => (r.fullName ?? '').startsWith(q));
      const next = from + limit < match.length ? String(from + limit) : null;
      return HttpResponse.json({
        data: match.slice(from, from + limit),
        meta: { requestId: id(1), nextCursor: next, limit },
      });
    }),
  );
}

const products = Array.from({ length: 130 }, (_, i) => ({
  ...f.product,
  id: id(1000 + i),
  code: `PL-${i}`,
  name: `Product ${i}`,
  version: i + 1,
  makerApprovalLimit: i === 129 ? { amountMinor: '12300000', currency: 'INR' } : null,
}));
const borrowers = Array.from({ length: 130 }, (_, i) => ({
  ...f.borrower,
  id: id(2000 + i),
  fullName: `Person ${i}`,
}));

describe('product limit editor', () => {
  it('reaches a product that is on no page of the screen, shows its limit, and saves against its version', async () => {
    paged('/loan-products', products, 100);
    const { user } = renderAt('/products');
    const panel = await screen.findByRole('region', { name: 'Maker approval limit' });
    await user.click(await within(panel).findByRole('button', { name: 'Show more loan products' }));
    await within(panel).findByRole('option', { name: 'PL-129 Product 129' });
    await user.selectOptions(within(panel).getByLabelText('Product'), id(1129));
    expect(within(panel).getByText(/Current limit/)).toHaveTextContent('1,23,000.00');
    const saves = capture('patch', '/loan-products/:id', { body: f.envelope(products[129]) });
    await user.type(within(panel).getByLabelText('Limit (₹)'), '200000');
    await user.click(within(panel).getByRole('button', { name: 'Save limit' }));
    await waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0].url).toContain(id(1129));
    expect(saves[0].headers.get('if-match')).toBe('"130"');
  });
});

describe('new application', () => {
  it('reaches borrower and product 130, by paging or by name', async () => {
    paged('/loan-products', products, 100);
    paged('/borrowers', borrowers, 100);
    const { user } = renderAt('/applications/new');
    await heading('New application');
    await user.type(screen.getByLabelText('Find a borrower by name'), 'Person 129');
    await user.selectOptions(await screen.findByLabelText('Borrower'), id(2129));
    // The chosen borrower stays chosen, and visible, when the search moves on.
    await user.clear(screen.getByLabelText('Find a borrower by name'));
    await user.type(screen.getByLabelText('Find a borrower by name'), 'Person 1');
    await waitFor(() => expect(screen.getByLabelText('Borrower')).toHaveValue(id(2129)));
    await user.click(screen.getByRole('button', { name: 'Show more loan products' }));
    await screen.findByRole('option', { name: /PL-129/ });
    await user.selectOptions(screen.getByLabelText('Loan product'), id(1129));
    await user.type(screen.getByLabelText('Amount (₹)'), '500000');
    await user.type(screen.getByLabelText('Tenure (months)'), '36');
    await user.type(screen.getByLabelText('Purpose'), 'Home');
    const sent = capture('post', '/loan-applications', { status: 201, body: f.envelope(f.application()) });
    await user.click(screen.getByRole('button', { name: 'Create application' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ borrowerId: id(2129), productId: id(1129) });
  });

  it('asks for a borrower and a product when none is chosen', async () => {
    const { user } = renderAt('/applications/new');
    await heading('New application');
    await user.click(screen.getByRole('button', { name: 'Create application' }));
    expect(await screen.findByText('Choose a borrower')).toBeInTheDocument();
    expect(screen.getByText('Choose a loan product')).toBeInTheDocument();
  });
});

describe('case assignment', () => {
  it('reaches member 205', async () => {
    const members = Array.from({ length: 205 }, (_, i) => ({
      userId: id(3000 + i),
      fullName: `Member ${i}`,
    }));
    paged('/underwriting/assignees', members, 200);
    server.use(
      http.get(`${f.BASE}/underwriting/cases/:id`, () =>
        HttpResponse.json(f.envelope(f.caseDetail({ status: 'CLAIMED', allowedActions: ['assign'] }))),
      ),
    );
    const { user } = renderAt(`/underwriting/${f.CASE_ID}`);
    await user.click(await screen.findByRole('button', { name: 'Show more members' }));
    await screen.findByRole('option', { name: 'Member 204' });
    await user.selectOptions(screen.getByLabelText('Assign to'), id(3204));
    const sent = capture('post', '/underwriting/cases/:id/assign', { body: f.envelope({}) });
    await user.click(screen.getByRole('button', { name: 'Assign case' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toEqual({ assigneeId: id(3204) });
  });
});
