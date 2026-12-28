// Borrower pages (FR-BOR-01 to FR-BOR-03, FR-DOC-01, NFR-SEC-04).
import { fireEvent, screen, within, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { renderAt, heading } from './render.jsx';
import { capture, server } from './msw.js';
import * as f from './fixtures.js';

describe('BorrowersPage', () => {
  it('lists masked borrowers and finds one by exact PAN', async () => {
    const calls = capture('post', '/borrowers/search', { body: f.page([f.borrower]) });
    const { user } = renderAt('/borrowers');
    await heading('Borrowers');
    expect(await screen.findByRole('link', { name: 'Asha Example' })).toBeInTheDocument();
    expect(screen.getByText('XXXXXX234F')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Exact PAN or phone (+91…)'), 'abcde1234f');
    await user.click(screen.getByRole('button', { name: 'Find' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({ pan: 'ABCDE1234F' });
  });

  it('searches by phone when the text is not a PAN', async () => {
    const calls = capture('post', '/borrowers/search', { body: f.page([]) });
    const { user } = renderAt('/borrowers');
    await heading('Borrowers');
    await user.type(screen.getByLabelText('Exact PAN or phone (+91…)'), '+91 00000 00000');
    await user.click(screen.getByRole('button', { name: 'Find' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toEqual({ phone: '+910000000000' });
  });

  it('hides New borrower from a read-only role', async () => {
    renderAt('/borrowers', { role: 'AUDITOR' });
    await heading('Borrowers');
    expect(screen.queryByRole('link', { name: 'New borrower' })).not.toBeInTheDocument();
  });
});

describe('BorrowerNewPage', () => {
  it('validates PAN and phone with the API patterns and sends nothing', async () => {
    const calls = capture('post', '/borrowers');
    const { user } = renderAt('/borrowers/new');
    await heading('New borrower');
    await user.type(screen.getByLabelText('Full name'), 'Asha Example');
    await user.type(screen.getByLabelText('Date of birth'), '1990-01-01');
    await user.type(screen.getByLabelText('PAN'), 'ABC123');
    await user.type(screen.getByLabelText('Mobile phone'), '12345');
    await user.click(screen.getByRole('button', { name: 'Create borrower' }));
    expect(await screen.findByText(/must be a PAN/)).toBeInTheDocument();
    expect(screen.getByText(/must be E.164/)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['2999-01-01', 'must not be in the future'],
    ['0199-01-01', 'must be within the last 130 years'],
  ])('refuses the date of birth %s and sends nothing', async (date, message) => {
    const calls = capture('post', '/borrowers');
    const { user } = renderAt('/borrowers/new');
    await heading('New borrower');
    await user.type(screen.getByLabelText('Full name'), 'Asha Example');
    fireEvent.change(screen.getByLabelText('Date of birth'), { target: { value: date } });
    await user.type(screen.getByLabelText('PAN'), 'abcde1234f');
    await user.click(screen.getByRole('button', { name: 'Create borrower' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('creates a borrower with income in minor units and opens it', async () => {
    const calls = capture('post', '/borrowers', { status: 201, body: f.envelope(f.borrower) });
    const { user } = renderAt('/borrowers/new');
    await heading('New borrower');
    await user.type(screen.getByLabelText('Full name'), 'Asha Example');
    await user.type(screen.getByLabelText('Date of birth'), '1990-01-01');
    await user.type(screen.getByLabelText('PAN'), 'abcde1234f');
    await user.type(screen.getByLabelText('Declared monthly income (₹)'), '75000');
    await user.click(screen.getByRole('button', { name: 'Create borrower' }));
    await heading('Asha Example');
    expect(calls[0].body).toEqual({
      type: 'INDIVIDUAL',
      fullName: 'Asha Example',
      dateOfBirth: '1990-01-01',
      employmentType: 'SALARIED',
      declaredMonthlyIncome: { amountMinor: '7500000', currency: 'INR' },
      pan: 'ABCDE1234F',
    });
  });

  it('shows an API duplicate error', async () => {
    capture('post', '/borrowers', {
      status: 409,
      body: f.apiError('DUPLICATE', 'A borrower with this PAN already exists.'),
    });
    const { user } = renderAt('/borrowers/new');
    await heading('New borrower');
    await user.type(screen.getByLabelText('Full name'), 'Asha Example');
    await user.type(screen.getByLabelText('Date of birth'), '1990-01-01');
    await user.type(screen.getByLabelText('PAN'), 'ABCDE1234F');
    await user.click(screen.getByRole('button', { name: 'Create borrower' }));
    expect(await screen.findByText('A borrower with this PAN already exists.')).toBeInTheDocument();
  });
});

describe('BorrowerDetailPage', () => {
  it('unmasks PAN and phone for a role with pii:read', async () => {
    const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
    await heading('Asha Example');
    await user.click(screen.getByRole('button', { name: 'Show PAN and phone' }));
    expect(await screen.findByText('ABCDE1234F')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Applications' })).toHaveTextContent('APP-202612-TESTREF1');
  });

  it('shows a not-found error from the API', async () => {
    server.use(
      http.get(`${f.BASE}/borrowers/:id`, () =>
        HttpResponse.json(f.apiError('NOT_FOUND', 'Borrower not found.'), { status: 404 }),
      ),
    );
    renderAt(`/borrowers/${f.BORROWER_ID}`);
    expect(await screen.findByText('Borrower not found.')).toBeInTheDocument();
  });

  it('uploads a file as multipart and asks for a file when none is chosen', async () => {
    const calls = capture('post', `/borrowers/${f.BORROWER_ID}/documents`, {
      status: 201,
      body: f.envelope({}),
    });
    const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
    await heading('Asha Example');
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(await screen.findByText('Choose a PDF or CSV file to upload.')).toBeInTheDocument();
    const file = new File(['%PDF-1.4 synthetic'], 'statement.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByLabelText('Statement (PDF or CSV, up to 20 MB)'), file);
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].headers.get('content-type')).toMatch(/^multipart\/form-data/);
  });
});

describe('BorrowerEditPage', () => {
  it('saves with If-Match and deletes with If-Match', async () => {
    const saved = capture('patch', `/borrowers/${f.BORROWER_ID}`, { body: f.envelope(f.borrower) });
    const deleted = capture('delete', `/borrowers/${f.BORROWER_ID}`, { status: 204 });
    const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
    await heading('Edit borrower');
    const name = screen.getByLabelText('Full name');
    await user.clear(name);
    await user.type(name, 'Asha R Example');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await heading('Asha Example');
    expect(saved[0].headers.get('if-match')).toBe('"1"');
    expect(saved[0].body).toMatchObject({
      fullName: 'Asha R Example',
      declaredMonthlyIncome: { amountMinor: '7500000' },
    });
    await user.click(screen.getByRole('link', { name: 'Edit' }));
    await heading('Edit borrower');
    await user.click(screen.getByRole('button', { name: 'Delete borrower' }));
    await heading('Borrowers');
    expect(deleted[0].headers.get('if-match')).toBe('"1"');
    expect(within(await screen.findByRole('table', { name: 'Borrowers' })).getAllByRole('row')).toHaveLength(
      2,
    );
  });

  it('saves a borrower whose saved date of birth breaks the rule, but refuses another wrong one', async () => {
    const odd = { ...f.borrower, dateOfBirth: '2999-01-01' };
    server.use(http.get(`*/borrowers/${f.BORROWER_ID}`, () => HttpResponse.json(f.envelope(odd))));
    const saved = capture('patch', `/borrowers/${f.BORROWER_ID}`, { body: f.envelope(odd) });
    const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
    await heading('Edit borrower');
    const date = screen.getByLabelText('Date of birth');
    fireEvent.change(date, { target: { value: '2999-01-02' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('must not be in the future')).toBeInTheDocument();
    expect(saved).toHaveLength(0);
    fireEvent.change(date, { target: { value: '2999-01-01' } });
    await user.type(screen.getByLabelText('Full name'), ' R');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].body).toMatchObject({ fullName: 'Asha Example R', dateOfBirth: '2999-01-01' });
  });
});
