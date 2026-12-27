// What a page says after something went wrong: the last attempt's own message, never an untrue one, and nothing left from
// an earlier visit or other numbers.
import { http, HttpResponse, delay } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { server, capture } from './msw.js';
import * as endpoints from '../src/api/endpoints.js';
import * as f from './fixtures.js';

const inr = (amountMinor) => ({ amountMinor, currency: 'INR' });
const ok = (d, status = 200) => HttpResponse.json(f.envelope(d), { status });
const err = (status, code, message) => HttpResponse.json(f.apiError(code, message), { status });
const at = () => screen.getByTestId('location').textContent;
const gate = () => {
  let open;
  const wait = new Promise((r) => (open = r));
  return { wait, open };
};

it('a PAN shown once is masked again on the next visit', async () => {
  server.use(
    http.get(`${f.BASE}/borrowers/:id`, ({ request }) => {
      if (new URL(request.url).searchParams.get('unmask') !== 'true') return ok(f.borrower);
      return ok({ ...f.borrower, pan: 'ABCDE1234F', phone: '+910000000000' });
    }),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
  await user.click(await screen.findByRole('button', { name: 'Show PAN and phone' }));
  await screen.findByText('ABCDE1234F');
  await user.click(screen.getByRole('link', { name: 'Borrowers' }));
  await heading('Borrowers');
  await user.click(await screen.findByRole('link', { name: 'Asha Example' }));
  await heading('Asha Example');
  await screen.findByRole('button', { name: 'Show PAN and phone' });
  await delay(100);
  expect(screen.queryByText('ABCDE1234F')).toBeNull();
});

it('a borrower edit whose answer was lost, saved again, is not blamed on someone else', async () => {
  let b = { ...f.borrower };
  let online = false;
  server.use(
    http.get(`${f.BASE}/borrowers/:id`, () => ok(b)),
    http.patch(`${f.BASE}/borrowers/:id`, async ({ request }) => {
      if (request.headers.get('if-match') !== `"${b.version}"`)
        return err(409, 'VERSION_MISMATCH', 'The record was changed by someone else.');
      b = { ...b, ...(await request.json()), version: b.version + 1 };
      return online ? ok(b) : HttpResponse.error();
    }),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
  await user.type(await screen.findByLabelText('Full name'), ' Two');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  online = true;
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await delay(300);
  expect(screen.getByRole('alert')).toHaveTextContent(/by an earlier change of your own/);
  await user.click(screen.getByRole('button', { name: 'Load the latest data' }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(screen.queryByText(/meanwhile/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await heading('Asha Example Two');
});

it('a role change whose answer was lost, sent again, is not blamed on someone else', async () => {
  let m = f.member();
  let online = false;
  server.use(
    http.get(`${f.BASE}/users`, () => HttpResponse.json(f.page([m]))),
    http.patch(`${f.BASE}/users/:id/role`, async ({ request }) => {
      if (request.headers.get('if-match') !== `"${m.version}"`)
        return err(409, 'VERSION_MISMATCH', 'Member was changed by someone else.');
      m = { ...m, ...(await request.json()), version: m.version + 1 };
      return online ? ok(m) : HttpResponse.error();
    }),
  );
  const { user } = renderAt('/settings/users');
  await user.selectOptions(await screen.findByLabelText(/New role for/), 'AUDITOR');
  await user.click(screen.getByRole('button', { name: 'Change role' }));
  await screen.findByRole('alert');
  online = true;
  await user.click(screen.getByRole('button', { name: 'Change role' }));
  expect(await screen.findByText(/by an earlier change of your own/)).toBeInTheDocument();
  expect(screen.queryByText(/Someone else changed/)).toBeNull();
});

it('the limit editor drops an old failure when the next action succeeds', async () => {
  let p = { ...f.product, makerApprovalLimit: inr('5000000') };
  let fail = true;
  server.use(
    http.get(`${f.BASE}/loan-products`, () => HttpResponse.json(f.page([p]))),
    http.patch(`${f.BASE}/loan-products/:id`, async ({ request }) => {
      if (fail) return err(503, 'SERVICE_UNAVAILABLE', 'Try later.');
      p = { ...p, ...(await request.json()), version: p.version + 1 };
      return ok(p);
    }),
  );
  const { user } = renderAt('/products');
  await screen.findByRole('option', { name: /PL-1/ });
  await user.selectOptions(screen.getByLabelText('Product'), f.PRODUCT_ID);
  await user.type(screen.getByLabelText('Limit (₹)'), '70000');
  await user.click(screen.getByRole('button', { name: 'Remove limit' }));
  await screen.findByText('Try later.');
  fail = false;
  await user.click(screen.getByRole('button', { name: 'Save limit' }));
  await waitFor(() => expect(p.version).toBe(2));
  await delay(300);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('after a refused submit, a failed withdrawal says why it failed', async () => {
  server.use(
    http.post(`${f.BASE}/loan-applications/:id/actions/submit`, () =>
      err(422, 'BUSINESS_RULE_VIOLATION', 'Amount is outside the product bounds.'),
    ),
    http.post(`${f.BASE}/loan-applications/:id/actions/withdraw`, () =>
      err(409, 'VERSION_MISMATCH', 'Changed.'),
    ),
  );
  const { user } = renderAt(`/applications/${f.APP_ID}`);
  await user.click(await screen.findByRole('button', { name: 'Submit application' }));
  await screen.findByText('Amount is outside the product bounds.');
  await user.type(screen.getByLabelText('Reason for withdrawal'), 'wrong amount');
  await user.click(screen.getByRole('button', { name: 'Withdraw' }));
  await delay(300);
  expect(screen.queryByText('Amount is outside the product bounds.')).toBeNull();
});

it('a refused delete is told, also after a failed save', async () => {
  server.use(
    http.patch(`${f.BASE}/borrowers/:id`, () => err(503, 'SERVICE_UNAVAILABLE', 'Try later.')),
    http.delete(`${f.BASE}/borrowers/:id`, () =>
      err(422, 'BUSINESS_RULE_VIOLATION', 'The borrower has an open application.'),
    ),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
  await user.type(await screen.findByLabelText('Full name'), ' Z');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText('Try later.');
  await user.click(screen.getByRole('button', { name: 'Delete borrower' }));
  await delay(300);
  expect(screen.queryByText('The borrower has an open application.')).not.toBeNull();
});

it('loading the latest data while the API is down says so', async () => {
  let down = false;
  server.use(
    http.get(`${f.BASE}/borrowers/:id`, () =>
      down ? err(503, 'SERVICE_UNAVAILABLE', 'Try later.') : ok(f.borrower),
    ),
    http.patch(`${f.BASE}/borrowers/:id`, () => err(409, 'VERSION_MISMATCH', 'Changed.')),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
  await user.type(await screen.findByLabelText('Full name'), ' Z');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  down = true;
  await user.click(await screen.findByRole('button', { name: 'Load the latest data' }));
  await delay(300);
  expect(screen.queryByText('Try later.')).not.toBeNull();
});

it('a case claimed by someone else meanwhile offers the latest data', async () => {
  server.use(
    http.get(`${f.BASE}/underwriting/cases/:id`, () => ok(f.caseDetail())),
    http.post(`${f.BASE}/underwriting/cases/:id/claim`, () =>
      err(409, 'CONFLICT', 'The case is already claimed.'),
    ),
  );
  const { user } = renderAt(`/underwriting/${f.CASE_ID}`);
  await user.click(await screen.findByRole('button', { name: 'Claim case' }));
  await screen.findByText('The case is already claimed.');
  expect(screen.queryByRole('button', { name: 'Load the latest data' })).not.toBeNull();
});

it('a calculator that failed does not show the result of other numbers', async () => {
  let up = true;
  server.use(
    http.post(`${f.BASE}/calculations/emi`, () =>
      up
        ? ok({ emi: inr('11111'), totalInterest: inr('1'), totalPayable: inr('2'), schedule: [] })
        : err(503, 'SERVICE_UNAVAILABLE', 'Try later.'),
    ),
  );
  const { user } = renderAt('/tools/calculators');
  await user.type(await screen.findByLabelText('Principal (₹)'), '100000');
  await user.type(screen.getByLabelText('Annual rate (%)'), '12');
  await user.type(screen.getByLabelText('Tenure (months)'), '12');
  await user.click(screen.getByRole('button', { name: 'Calculate EMI' }));
  await screen.findByText('₹111.11');
  up = false;
  await user.type(screen.getByLabelText('Principal (₹)'), '00');
  await user.click(screen.getByRole('button', { name: 'Calculate EMI' }));
  await screen.findByText('Try later.');
  expect(screen.queryByText('₹111.11')).toBeNull();
});

it('a result is taken away when its numbers change', async () => {
  server.use(http.post(`${f.BASE}/calculations/dti`, () => ok({ dti: '0.4000', capped: false })));
  const { user } = renderAt('/tools/calculators');
  await user.type(await screen.findByLabelText('Monthly income (₹)'), '100000');
  await user.type(screen.getByLabelText('Existing monthly obligations (₹)'), '30000');
  await user.type(screen.getByLabelText('Proposed EMI (₹)'), '10000');
  await user.click(screen.getByRole('button', { name: 'Calculate DTI' }));
  await screen.findByText('0.4000');
  await user.type(screen.getByLabelText('Proposed EMI (₹)'), '0');
  expect(screen.queryByText('0.4000')).toBeNull();
});

it('the header shows the new organization name after it is saved', async () => {
  let saved = f.session('ORG_OWNER').organization.name;
  server.use(
    http.patch(`${f.BASE}/organizations/current`, async ({ request }) => {
      const changes = await request.json();
      saved = changes.name;
      return ok({ ...f.organization, ...changes, version: 3 });
    }),
  );
  server.use(
    http.post(`${f.BASE}/auth/refresh`, () =>
      ok({
        ...f.session('ORG_OWNER'),
        organization: { ...f.session('ORG_OWNER').organization, name: saved },
      }),
    ),
  );
  const { user } = renderAt('/settings/organization');
  const name = await screen.findByLabelText('Display name');
  await user.clear(name);
  await user.type(name, 'Renamed Lender');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await delay(300);
  expect(screen.getByRole('banner')).toHaveTextContent('Renamed Lender');
});

it('a login waits for a refresh another tab has running, whose late answer would replace its cookie', async () => {
  const running = gate();
  const locks = { request: vi.fn(async (_name, _options, fn) => running.wait.then(fn)) };
  Object.defineProperty(window.navigator, 'locks', { value: locks, configurable: true });
  onTestFinished(() => void Reflect.deleteProperty(window.navigator, 'locks'));
  const logins = capture('post', '/auth/login', { body: f.envelope(f.session('ORG_OWNER')) });
  const done = endpoints.auth.login({ email: 'a@example.com', password: 'x' });
  await delay(50);
  expect(logins).toHaveLength(0);
  running.open();
  await done;
  expect(logins).toHaveLength(1);
});

it('an application made again on a new form is a new one, also with the same details', async () => {
  const stored = new Map();
  let lost = true;
  let n = 0;
  server.use(
    http.post(`${f.BASE}/loan-applications`, ({ request }) => {
      const key = request.headers.get('idempotency-key');
      if (!stored.has(key)) stored.set(key, { ...f.application(), id: f.APP_ID.slice(0, -1) + ++n });
      return lost ? HttpResponse.error() : ok(stored.get(key), 201);
    }),
  );
  const { user } = renderAt('/applications/new');
  const fill = async () => {
    await user.selectOptions(await screen.findByLabelText('Borrower'), f.BORROWER_ID);
    await user.selectOptions(screen.getByLabelText('Loan product'), f.PRODUCT_ID);
    await user.type(screen.getByLabelText('Amount (₹)'), '500000');
    await user.type(screen.getByLabelText('Tenure (months)'), '36');
    await user.type(screen.getByLabelText('Purpose'), 'Home');
    await user.click(screen.getByRole('button', { name: 'Create application' }));
  };
  await fill();
  await screen.findByRole('alert');
  lost = false;
  await user.click(screen.getByRole('link', { name: 'Applications' })); // the person finds it there and withdraws it
  await heading('Applications');
  await user.click(await screen.findByRole('link', { name: 'New application' }));
  await fill();
  await waitFor(() => expect(at()).toMatch(/\/applications\/0/));
  expect(n).toBe(2);
});

it('logging out hides the pages at once, however slow the API', async () => {
  server.use(http.post(`${f.BASE}/auth/logout`, () => delay('infinite')));
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
  await heading('Asha Example');
  await user.click(screen.getByRole('button', { name: 'Log out' }));
  expect(await screen.findByText('Logging out…')).toBeInTheDocument();
  expect(screen.queryByText('Asha Example')).toBeNull();
});
