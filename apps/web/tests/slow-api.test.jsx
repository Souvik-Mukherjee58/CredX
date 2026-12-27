// What a person sees when the API is slow, fails or loses its answer while they work on a form: nothing is saved twice,
// nothing typed is lost without a question, and no message says something untrue.
import { http, HttpResponse, delay } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { server } from './msw.js';
import { SESSION_CHANNEL } from '../src/lib/session-broadcast.js';
import { LEAVE_QUESTION } from '../src/lib/unsaved.js';
import * as f from './fixtures.js';

const inr = (amountMinor) => ({ amountMinor, currency: 'INR' });
const ok = (d) => HttpResponse.json(f.envelope(d));
const down = () => HttpResponse.json(f.apiError('SERVICE_UNAVAILABLE', 'Try later.'), { status: 503 });
const gate = () => {
  let open;
  const wait = new Promise((r) => (open = r));
  return { wait, open };
};
const at = () => screen.getByTestId('location').textContent;

it('a calculator does not start again while it is calculating, so an old answer never replaces a newer one', async () => {
  const answer = gate();
  server.use(
    http.post(`${f.BASE}/calculations/emi`, async () => {
      await answer.wait;
      return ok({ emi: inr('11111'), totalInterest: inr('1'), totalPayable: inr('2'), schedule: [] });
    }),
    http.post(`${f.BASE}/calculations/dti`, async () => {
      await answer.wait;
      return ok({ dti: '0.2500', capped: false });
    }),
  );
  const { user } = renderAt('/tools/calculators');
  await user.type(await screen.findByLabelText('Principal (₹)'), '100000');
  await user.type(screen.getByLabelText('Annual rate (%)'), '12');
  await user.type(screen.getByLabelText('Tenure (months)'), '12');
  await user.type(screen.getByLabelText('Monthly income (₹)'), '100000');
  await user.type(screen.getByLabelText('Existing monthly obligations (₹)'), '25000');
  await user.type(screen.getByLabelText('Proposed EMI (₹)'), '1');
  const buttons = ['Calculate EMI', 'Calculate DTI'].map((name) => screen.getByRole('button', { name }));
  for (const button of buttons) await user.click(button);
  for (const button of buttons) expect(button).toBeDisabled();
  answer.open();
  await screen.findByText('₹111.11');
  await waitFor(() => buttons.forEach((button) => expect(button).toBeEnabled()));
});

it('pressing Create again after a lost answer sends the same key, so there is one application', async () => {
  const created = new Map();
  let online = false;
  server.use(
    http.post(`${f.BASE}/loan-applications`, ({ request }) => {
      const key = request.headers.get('idempotency-key');
      if (!created.has(key)) created.set(key, true); // the server applies it ...
      return online ? HttpResponse.json(f.envelope(f.application()), { status: 201 }) : HttpResponse.error(); // ... and the answer is lost
    }),
  );
  const { user } = renderAt('/applications/new');
  await user.selectOptions(await screen.findByLabelText('Borrower'), f.BORROWER_ID);
  await user.selectOptions(screen.getByLabelText('Loan product'), f.PRODUCT_ID);
  await user.type(screen.getByLabelText('Amount (₹)'), '500000');
  await user.type(screen.getByLabelText('Tenure (months)'), '36');
  await user.type(screen.getByLabelText('Purpose'), 'Home');
  await user.click(screen.getByRole('button', { name: 'Create application' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/may have been saved.*safe/);
  online = true;
  await user.click(screen.getByRole('button', { name: 'Create application' }));
  await waitFor(() => expect(at()).toBe(`/applications/${f.APP_ID}`));
  expect(created.size).toBe(1);
});

it('a login in another tab while the API has a short failure does not log this tab out', async () => {
  const { user } = renderAt('/borrowers/new');
  await user.type(await screen.findByLabelText('Full name'), 'Typed Name');
  server.use(http.post(`${f.BASE}/auth/refresh`, down));
  const other = new BroadcastChannel(SESSION_CHANNEL);
  other.postMessage({ type: 'login' });
  await delay(300);
  other.close();
  expect(at()).toBe('/borrowers/new');
  expect(screen.getByLabelText('Full name')).toHaveValue('Typed Name');
});

it('an emptied income is sent as null, so it is removed', async () => {
  let sent;
  server.use(
    http.patch(`${f.BASE}/borrowers/:id`, async ({ request }) => {
      sent = await request.json();
      return ok(f.borrower);
    }),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
  await user.clear(await screen.findByLabelText('Declared monthly income (₹)'));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(at()).toBe(`/borrowers/${f.BORROWER_ID}`));
  expect(sent).toMatchObject({ declaredMonthlyIncome: null });
});

/** An organization that checks If-Match, as the API does. */
function organizationApi() {
  const st = { org: { ...f.organization }, failReads: false, patchGate: null };
  server.use(
    http.get(`${f.BASE}/organizations/current`, () => (st.failReads ? down() : ok(st.org))),
    http.patch(`${f.BASE}/organizations/current`, async ({ request }) => {
      const body = await request.json();
      if (st.patchGate) await st.patchGate;
      if (request.headers.get('if-match') !== `"${st.org.version}"`)
        return HttpResponse.json(f.apiError('VERSION_MISMATCH', 'Changed.'), { status: 409 });
      st.org = { ...st.org, ...body, version: st.org.version + 1 };
      return ok(st.org);
    }),
  );
  return st;
}

it('a saved organization needs no second read: when reads fail, the save is still a success', async () => {
  const st = organizationApi();
  const { user } = renderAt('/settings/organization');
  await user.type(await screen.findByLabelText('Display name'), ' X');
  st.failReads = true;
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(st.org.version).toBe(f.organization.version + 1));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  expect(screen.queryByRole('alert')).toBeNull();
  // The next save is based on the one before.
  await user.type(screen.getByLabelText('Display name'), 'Y');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(st.org.name).toMatch(/ XY$/));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('text typed while a save is running is kept', async () => {
  const st = organizationApi();
  const g = gate();
  st.patchGate = g.wait;
  const { user } = renderAt('/settings/organization');
  await user.type(await screen.findByLabelText('Display name'), ' X');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await user.type(screen.getByLabelText('Legal name'), 'Typed Legal Name Ltd');
  g.open();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  await delay(100);
  expect(screen.getByLabelText('Legal name')).toHaveValue('Typed Legal Name Ltd');
});

async function fillBorrower(user) {
  await user.type(await screen.findByLabelText('Full name'), 'Typed Name');
  await user.type(screen.getByLabelText('Date of birth'), '1990-01-01');
  await user.type(screen.getByLabelText('PAN'), 'ABCDE1234F');
}

it('a slow create does not pull a person off the page they went to', async () => {
  const g = gate();
  server.use(
    http.post(`${f.BASE}/borrowers`, async () => {
      await g.wait;
      return HttpResponse.json(f.envelope(f.borrower), { status: 201 });
    }),
  );
  const { user } = renderAt('/borrowers/new');
  await fillBorrower(user);
  await user.click(screen.getByRole('button', { name: 'Create borrower' }));
  await user.click(screen.getByRole('link', { name: 'Applications' }));
  await heading('Applications');
  g.open();
  await delay(300);
  expect(at()).toBe('/applications');
});

it('leaving while a save is running asks first', async () => {
  const g = gate();
  server.use(
    http.post(`${f.BASE}/borrowers`, async () => {
      await g.wait;
      return down();
    }),
  );
  const { user } = renderAt('/borrowers/new');
  await fillBorrower(user);
  await user.click(screen.getByRole('button', { name: 'Create borrower' }));
  await user.click(screen.getByRole('link', { name: 'Applications' }));
  g.open();
  await delay(300);
  expect(window.confirm).toHaveBeenCalledWith(LEAVE_QUESTION);
});

it('the invitation link names its person, and is gone when another is invited', async () => {
  server.use(
    http.post(`${f.BASE}/auth/invitations`, async ({ request }) => {
      const { email } = await request.json();
      if (email.startsWith('b')) return down();
      return HttpResponse.json(
        f.envelope({
          id: f.CASE_ID,
          email,
          role: 'CREDIT_ANALYST',
          expiresAt: '2026-12-31T00:00:00.000Z',
          acceptUrl: 'http://x/invitations/accept#token=FOR-A',
        }),
        { status: 201 },
      );
    }),
  );
  const { user } = renderAt('/settings/users');
  const email = await screen.findByLabelText('Email to invite');
  await user.type(email, 'a@example.com');
  await user.click(screen.getByRole('button', { name: 'Invite' }));
  expect((await screen.findByText(/FOR-A/)).parentElement).toHaveTextContent('a@example.com');
  await user.clear(email);
  await user.type(email, 'b@example.com');
  await user.click(screen.getByRole('button', { name: 'Invite' }));
  await screen.findByText('Try later.');
  expect(screen.queryByText(/FOR-A/)).toBeNull();
});

it('after a return to the maker, leaving does not ask about conditions no longer on screen', async () => {
  let kase = { status: 'PENDING_APPROVAL', allowedActions: ['checker_approve', 'checker_return'] };
  server.use(
    http.get(`${f.BASE}/underwriting/cases/:id`, () => ok(f.caseDetail(kase))),
    http.get(`${f.BASE}/underwriting/cases`, () => HttpResponse.json(f.page([]))),
    http.post(`${f.BASE}/underwriting/cases/:id/checker-return`, () => {
      kase = { status: 'CLAIMED', allowedActions: [], version: 3 };
      return ok(f.underwritingCase(kase));
    }),
  );
  const { user } = renderAt(`/underwriting/${f.CASE_ID}`);
  await user.type(await screen.findByLabelText(/Conditions for approval/), 'maybe');
  await user.type(screen.getByLabelText('Reason for return'), 'no');
  await user.click(screen.getByRole('button', { name: 'Return to maker' }));
  await waitFor(() => expect(screen.queryByLabelText('Reason for return')).toBeNull());
  await user.click(screen.getByRole('link', { name: 'Dashboard' }));
  expect(window.confirm).not.toHaveBeenCalledWith(LEAVE_QUESTION);
});

it('deleting a borrower with typed text goes to the list without a question about it', async () => {
  server.use(http.delete(`${f.BASE}/borrowers/:id`, () => new HttpResponse(null, { status: 204 })));
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
  await user.type(await screen.findByLabelText('Full name'), ' Z');
  await user.click(screen.getByRole('button', { name: 'Delete borrower' }));
  await waitFor(() => expect(at()).toBe('/borrowers'));
  expect(window.confirm).not.toHaveBeenCalledWith(LEAVE_QUESTION);
});

it('a file over the limit is refused before it is sent', async () => {
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
  const input = await screen.findByLabelText(/Statement/);
  const file = new File(['%PDF-'], 'statement.pdf', { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: 20 * 1024 * 1024 + 1 });
  await user.upload(input, file);
  await user.click(screen.getByRole('button', { name: 'Upload' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('larger than 20 MB');
});
