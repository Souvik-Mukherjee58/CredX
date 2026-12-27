// After a save that worked: the page shows it, whatever the next read does, and nothing is done twice or lost on the way out.
import { http, HttpResponse, delay } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { server } from './msw.js';
import { RUNNING_QUESTION } from '../src/lib/unsaved.js';
import * as f from './fixtures.js';

const ok = (d, status = 200) => HttpResponse.json(f.envelope(d), { status });
const err = (status, code, message) => HttpResponse.json(f.apiError(code, message), { status });
const alerts = () => screen.queryAllByRole('alert').map((a) => a.textContent);
const gate = () => {
  let open;
  const wait = new Promise((r) => (open = r));
  return { wait, open };
};
const mismatch = () => err(409, 'VERSION_MISMATCH', 'Changed.');
const stale = (request, r) => request.headers.get('if-match') !== `"${r.version}"`;

/** An application API with versions. */
function appApi() {
  const st = { a: f.application(), lose: false, readsFail: false, calls: [] };
  const act = (verb, status) =>
    http.post(`${f.BASE}/loan-applications/:id/actions/${verb}`, ({ request }) => {
      st.calls.push(verb);
      if (stale(request, st.a)) return mismatch();
      st.a = { ...st.a, status, version: st.a.version + 1, allowedActions: ['withdraw'] };
      return st.lose ? HttpResponse.error() : ok(st.a);
    });
  server.use(
    http.get(`${f.BASE}/loan-applications/:id`, () =>
      st.readsFail
        ? err(503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable; retry shortly.')
        : ok(st.a),
    ),
    act('submit', 'SUBMITTED'),
    act('withdraw', 'WITHDRAWN'),
  );
  return st;
}

it('a withdrawal after a submit whose answer was lost does not say who changed the application', async () => {
  const st = appApi();
  st.lose = true;
  // the first send is applied and its answer lost; the resend meets a dead network too
  server.use(
    http.post(`${f.BASE}/loan-applications/:id/actions/submit`, () => {
      if (st.a.version === 1) st.a = { ...st.a, status: 'SUBMITTED', version: 2 };
      return HttpResponse.error();
    }),
  );
  const { user } = renderAt(`/applications/${f.APP_ID}`);
  await user.click(await screen.findByRole('button', { name: 'Submit application' }));
  await screen.findByText(/may have been saved/);
  st.lose = false;
  await user.type(screen.getByLabelText('Reason for withdrawal'), 'mistake');
  await user.click(screen.getByRole('button', { name: 'Withdraw' }));
  expect(await screen.findByText(/by someone else or by an earlier change of your own/)).toBeInTheDocument();
});

it('after staying on the edit page, the next save is not blamed on someone else', async () => {
  let b = { ...f.borrower };
  const g = gate();
  let first = true;
  server.use(
    http.get(`${f.BASE}/borrowers/:id`, () => ok(b)),
    http.patch(`${f.BASE}/borrowers/:id`, async ({ request }) => {
      if (stale(request, b)) return mismatch();
      const body = await request.json();
      if (first) await g.wait;
      first = false;
      b = { ...b, ...body, version: b.version + 1 };
      return ok(b);
    }),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
  const name = await screen.findByLabelText('Full name');
  await user.type(name, ' Two');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await user.type(name, ' Three'); // typed during the save
  window.confirm.mockReturnValue(false); // stays, to keep what was typed
  g.open();
  await delay(200);
  expect(await screen.findByText(/Saved, without what you typed after you sent it/)).toBeInTheDocument();
  window.confirm.mockReturnValue(true);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await heading('Asha Example Two Three');
  expect(b.version).toBe(3);
});

it('after staying on the new-application page, the page says the application exists and creates no second one', async () => {
  const g = gate();
  const made = [];
  server.use(
    http.post(`${f.BASE}/loan-applications`, async ({ request }) => {
      made.push(await request.json());
      if (made.length === 1) await g.wait;
      return ok(f.application(), 201);
    }),
  );
  const { user } = renderAt('/applications/new');
  await user.selectOptions(await screen.findByLabelText('Borrower'), f.BORROWER_ID);
  await user.selectOptions(screen.getByLabelText('Loan product'), f.PRODUCT_ID);
  await user.type(screen.getByLabelText('Amount (₹)'), '500000');
  await user.type(screen.getByLabelText('Tenure (months)'), '36');
  await user.type(screen.getByLabelText('Purpose'), 'Home');
  await user.click(screen.getByRole('button', { name: 'Create application' }));
  await user.type(screen.getByLabelText('Purpose'), ' renovation');
  window.confirm.mockReturnValue(false);
  g.open();
  await delay(200);
  expect(screen.getByRole('link', { name: 'Open the application' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Create application' })).toBeNull();
  expect(made).toHaveLength(1);
});

it('a submit that worked is not shown as a failure when the read after it fails', async () => {
  const st = appApi();
  const { user } = renderAt(`/applications/${f.APP_ID}`);
  const button = await screen.findByRole('button', { name: 'Submit application' });
  st.readsFail = true;
  await user.click(button);
  await delay(300);
  expect(screen.queryByRole('button', { name: 'Submit application' })).toBeNull();
  expect(screen.getAllByText('Submitted')[0]).toBeInTheDocument();
  expect(st.calls).toEqual(['submit']);
});

it('a claim that worked is not blamed on someone else when the read after it fails', async () => {
  let c = f.underwritingCase();
  let fail = false;
  server.use(
    http.get(`${f.BASE}/underwriting/cases/:id`, () =>
      fail ? err(503, 'SERVICE_UNAVAILABLE', 'Try later.') : ok({ ...f.caseDetail(), case: c }),
    ),
    http.post(`${f.BASE}/underwriting/cases/:id/claim`, () => {
      if (c.status === 'CLAIMED') return err(409, 'CONFLICT', 'The case is already claimed.');
      c = { ...c, status: 'CLAIMED', assigneeId: f.USER_ID, version: 3, allowedActions: ['approve'] };
      fail = true;
      return ok(c);
    }),
  );
  const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'UNDERWRITER' });
  await user.click(await screen.findByRole('button', { name: 'Claim case' }));
  await delay(200);
  expect(screen.queryByRole('button', { name: 'Claim case' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Record decision' })).toBeEnabled();
});

it('while an approval is being saved, the case cannot also be returned', async () => {
  let c = f.underwritingCase({
    status: 'PENDING_APPROVAL',
    allowedActions: ['checker_approve', 'checker_return'],
  });
  const g = gate();
  server.use(
    http.get(`${f.BASE}/underwriting/cases/:id`, () => ok({ ...f.caseDetail(), case: c })),
    http.post(`${f.BASE}/underwriting/cases/:id/checker-approve`, async () => {
      c = { ...c, status: 'DECIDED', outcome: 'APPROVED', version: 3, allowedActions: [] };
      await g.wait;
      return ok(c);
    }),
    http.post(`${f.BASE}/underwriting/cases/:id/checker-return`, ({ request }) =>
      stale(request, c) ? mismatch() : ok(c),
    ),
  );
  const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'SENIOR_UNDERWRITER' });
  await user.type(await screen.findByLabelText('Reason for return'), 'x');
  await user.click(screen.getByRole('button', { name: 'Approve as checker' }));
  expect(screen.getByRole('button', { name: 'Return to maker' })).toBeDisabled();
  g.open();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Return to maker' })).toBeNull());
});

it('text of a panel that is gone does not hold a person back', async () => {
  let c = f.underwritingCase({
    status: 'CLAIMED',
    assigneeId: f.USER_ID,
    allowedActions: ['approve', 'reject', 'assign'],
  });
  server.use(
    http.get(`${f.BASE}/underwriting/assignees`, () => HttpResponse.json(f.page([]))),
    http.get(`${f.BASE}/underwriting/cases`, () => HttpResponse.json(f.page([]))),
    http.get(`${f.BASE}/underwriting/cases/:id`, () => ok({ ...f.caseDetail(), case: c })),
    http.post(`${f.BASE}/underwriting/cases/:id/assign`, () => {
      c = { ...c, status: 'QUEUED', assigneeId: null, version: 3, allowedActions: ['claim'] };
      return ok(c);
    }),
  );
  const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'SENIOR_UNDERWRITER' });
  await user.type(await screen.findByLabelText('Reason codes'), 'X');
  await user.click(screen.getByRole('button', { name: 'Return to queue' }));
  await screen.findByRole('button', { name: 'Claim case' });
  expect(screen.queryByLabelText('Reason codes')).toBeNull();
  window.confirm.mockClear();
  await user.click(screen.getByRole('link', { name: 'Underwriting' }));
  await heading('Underwriting queue');
  expect(window.confirm).not.toHaveBeenCalled();
});

it('a space typed first in the name filter is not an error', async () => {
  server.use(
    http.get(`${f.BASE}/borrowers`, ({ request }) => {
      const q = new URL(request.url).searchParams.get('q');
      return q !== null && !q.trim() // as the API answers
        ? err(400, 'VALIDATION_FAILED', 'Request validation failed.')
        : HttpResponse.json(f.page([f.borrower]));
    }),
  );
  const { user } = renderAt('/borrowers');
  await user.type(await screen.findByLabelText('Search by name prefix'), ' ');
  await delay(200);
  expect(alerts()).toEqual([]);
});

it('leaving while a file is uploading asks first', async () => {
  const g = gate();
  server.use(
    http.post(`${f.BASE}/borrowers/:id/documents`, async () => {
      await g.wait;
      return err(
        400,
        'VALIDATION_FAILED',
        'PDFs with JavaScript, embedded files or launch actions are not accepted.',
      );
    }),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
  await user.upload(
    await screen.findByLabelText(/Statement/),
    new File(['%PDF-1.4'], 's.pdf', { type: 'application/pdf' }),
  );
  await user.click(screen.getByRole('button', { name: 'Upload' }));
  window.confirm.mockReturnValue(false);
  await user.click(screen.getByRole('link', { name: 'Applications' }));
  expect(window.confirm).toHaveBeenCalledWith(RUNNING_QUESTION);
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  g.open();
  expect(await screen.findByText(/are not accepted/)).toBeInTheDocument();
});

it('deactivating after a role change whose answer was lost does not say who changed the member', async () => {
  let m = f.member();
  server.use(
    http.get(`${f.BASE}/users`, () => HttpResponse.json(f.page([m]))),
    http.patch(`${f.BASE}/users/:id/role`, async ({ request }) => {
      m = { ...m, ...(await request.json()), version: m.version + 1 };
      return HttpResponse.error();
    }),
    http.post(`${f.BASE}/users/:id/deactivate`, ({ request }) => (stale(request, m) ? mismatch() : ok(m))),
  );
  const { user } = renderAt('/settings/users');
  await user.selectOptions(await screen.findByLabelText(/New role for/), 'AUDITOR');
  await user.click(screen.getByRole('button', { name: 'Change role' }));
  await screen.findByText(/may have been saved/);
  await user.click(screen.getByRole('button', { name: 'Deactivate' }));
  expect(await screen.findByText(/by someone else or by an earlier change of your own/)).toBeInTheDocument();
});
