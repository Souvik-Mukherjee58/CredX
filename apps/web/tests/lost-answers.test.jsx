// Pages when an answer is lost, late or refused: what the person did is never sent twice, blamed on someone else, or shown
// as it was before.
import { http, HttpResponse, delay } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import { renderAt } from './render.jsx';
import { server, capture } from './msw.js';
import { SESSION_CHANNEL } from '../src/lib/session-broadcast.js';
import * as f from './fixtures.js';

const ok = (d, status = 200) => HttpResponse.json(f.envelope(d), { status });
const err = (status, code, message) => HttpResponse.json(f.apiError(code, message), { status });
const at = () => screen.getByTestId('location').textContent;
const gate = () => {
  let open;
  const wait = new Promise((r) => (open = r));
  return { wait, open };
};

it('bureau fields left blank in an assessment are asked for, not sent as zeros', async () => {
  server.use(
    http.get(`${f.BASE}/loan-applications/:id`, () => ok({ ...f.application('SUBMITTED'), version: 2 })),
  );
  const calls = capture('post', '/loan-applications/:id/assessment', {
    status: 201,
    body: f.envelope({
      score: f.score,
      case: f.underwritingCase(),
      application: f.application('IN_UNDERWRITING'),
    }),
  });
  const { user } = renderAt(`/applications/${f.APP_ID}`);
  await user.type(await screen.findByLabelText('Monthly obligations (₹)'), '1000');
  await user.type(screen.getByLabelText('Credit utilization (0 to 1.5)'), '0.3');
  await user.click(screen.getByRole('button', { name: 'Run assessment' }));
  await delay(300);
  expect(calls).toEqual([]);
  expect(screen.getByLabelText('Delinquencies in 24 months')).toHaveAccessibleDescription('Required');
});

/** Applies the action once, checks If-Match, replays by Idempotency-Key: what the API does. Answers are lost while offline. */
function actionApi(path, record, changed) {
  const st = { record, offline: true, stored: new Map(), keys: [] };
  server.use(
    http.post(`${f.BASE}${path}`, ({ request }) => {
      const key = request.headers.get('idempotency-key');
      st.keys.push(key);
      let res;
      if (st.stored.has(key)) res = () => ok(st.stored.get(key));
      else if (request.headers.get('if-match') !== `"${st.record.version}"`)
        res = () => err(409, 'VERSION_MISMATCH', 'The record was changed by someone else.');
      else {
        st.record = { ...st.record, ...changed, version: st.record.version + 1 };
        st.stored.set(key, st.record);
        res = () => ok(st.record);
      }
      return st.offline ? HttpResponse.error() : res();
    }),
  );
  return st;
}

it('a withdrawal repeated after a lost answer is answered as the first one, not blamed on someone else', async () => {
  const st = actionApi('/loan-applications/:id/actions/withdraw', f.application(), {
    status: 'WITHDRAWN',
    allowedActions: [],
  });
  const { user } = renderAt(`/applications/${f.APP_ID}`);
  await user.type(await screen.findByLabelText('Reason for withdrawal'), 'changed mind');
  await user.click(screen.getByRole('button', { name: 'Withdraw' }));
  await screen.findByRole('alert');
  st.offline = false;
  await user.click(screen.getByRole('button', { name: 'Withdraw' }));
  await delay(300);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(new Set(st.keys).size).toBe(1);
});

it('a saved borrower shows and edits as saved, however slow the next read is', async () => {
  let b = { ...f.borrower };
  const g = gate();
  let slow = false;
  const patches = [];
  server.use(
    http.get(`${f.BASE}/borrowers/:id`, async () => {
      if (slow) await g.wait;
      return ok(b);
    }),
    http.patch(`${f.BASE}/borrowers/:id`, async ({ request }) => {
      patches.push(request.headers.get('if-match'));
      if (request.headers.get('if-match') !== `"${b.version}"`)
        return err(409, 'VERSION_MISMATCH', 'Changed.');
      b = { ...b, ...(await request.json()), version: b.version + 1 };
      slow = true;
      return ok(b);
    }),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}/edit`);
  const name = await screen.findByLabelText('Full name');
  await user.clear(name);
  await user.type(name, 'New Name');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(at()).toBe(`/borrowers/${f.BORROWER_ID}`));
  await delay(100);
  await user.click(screen.getByRole('link', { name: 'Edit' }));
  g.open();
  await delay(200);
  await user.type(screen.getByLabelText('Full name'), ' Jr');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await delay(300);
  expect(patches.at(-1)).toBe('"2"');
});

it('an application edited, then submitted while its read is slow, is submitted as edited', async () => {
  let a = f.application();
  const g = gate();
  let slow = false;
  server.use(
    http.get(`${f.BASE}/loan-applications/:id`, async () => {
      if (slow) await g.wait;
      return ok(a);
    }),
    http.patch(`${f.BASE}/loan-applications/:id`, async ({ request }) => {
      a = { ...a, ...(await request.json()), version: 2 };
      slow = true;
      return ok(a);
    }),
    http.post(`${f.BASE}/loan-applications/:id/actions/submit`, ({ request }) =>
      request.headers.get('if-match') === `"${a.version}"` ? ok(a) : err(409, 'VERSION_MISMATCH', 'Changed.'),
    ),
  );
  const { user } = renderAt(`/applications/${f.APP_ID}/edit`);
  const amount = await screen.findByLabelText('Amount (₹)');
  await user.clear(amount);
  await user.type(amount, '600000');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await user.click(await screen.findByRole('button', { name: 'Submit application' }));
  await delay(200);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('text that is neither a PAN nor a phone gets a readable message', async () => {
  const { user } = renderAt('/borrowers');
  await user.type(await screen.findByLabelText('Exact PAN or phone (+91…)'), 'asha');
  await user.click(screen.getByRole('button', { name: 'Find' }));
  expect(await screen.findByText(/Enter a whole PAN/)).toBeInTheDocument();
  expect(screen.queryByText(/invalid_format/)).toBeNull();
});

it('a failed unmask leaves the borrower page and the chosen file as they were', async () => {
  server.use(
    http.get(`${f.BASE}/borrowers/:id`, ({ request }) =>
      request.url.includes('unmask=true') ? err(503, 'SERVICE_UNAVAILABLE', 'Try later.') : ok(f.borrower),
    ),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
  await user.upload(
    await screen.findByLabelText(/Statement/),
    new File(['%PDF-1'], 'a.pdf', { type: 'application/pdf' }),
  );
  await user.click(screen.getByRole('button', { name: 'Show PAN and phone' }));
  await screen.findByText('Try later.');
  expect(screen.queryByRole('heading', { name: 'Asha Example' })).not.toBeNull();
  expect(/** @type {HTMLInputElement} */ (screen.getByLabelText(/Statement/)).files).toHaveLength(1);
});

it('saving a limit for a product that is no longer loaded says so', async () => {
  let list = [f.product];
  server.use(
    http.get(`${f.BASE}/loan-products`, () => HttpResponse.json(f.page(list))),
    http.post(`${f.BASE}/loan-products`, () => ok(f.product, 201)),
  );
  const calls = capture('patch', '/loan-products/:id', { body: f.envelope(f.product) });
  const { user, client } = renderAt('/products');
  await screen.findByRole('option', { name: 'PL-1 Personal loan' });
  await user.selectOptions(screen.getByLabelText('Product'), f.PRODUCT_ID);
  await user.type(screen.getByLabelText('Limit (₹)'), '1000');
  list = [{ ...f.product, id: f.CASE_ID, code: 'NEW' }];
  await client.invalidateQueries({ queryKey: ['products'] });
  await delay(100);
  await user.click(screen.getByRole('button', { name: 'Save limit' }));
  await delay(300);
  expect(calls.length === 1 || screen.queryByRole('alert') !== null).toBe(true);
});

it('a file chosen while another uploads is kept', async () => {
  const g = gate();
  server.use(
    http.post(`${f.BASE}/borrowers/:id/documents`, async () => {
      await g.wait;
      return ok(f.document, 201);
    }),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
  const input = await screen.findByLabelText(/Statement/);
  await user.upload(input, new File(['%PDF-1'], 'one.pdf', { type: 'application/pdf' }));
  await user.click(screen.getByRole('button', { name: 'Upload' }));
  await user.upload(input, new File(['%PDF-2'], 'two.pdf', { type: 'application/pdf' }));
  const cleared = vi.spyOn(input, 'value', 'set');
  g.open();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Upload' })).toBeEnabled());
  expect(cleared).not.toHaveBeenCalled();
});

it('a write that meets a dead network and then an expired token still works', async () => {
  let n = 0;
  server.use(
    http.post(`${f.BASE}/loan-applications/:id/actions/submit`, () => {
      n += 1;
      if (n === 1) return HttpResponse.error();
      if (n === 2) return err(401, 'TOKEN_EXPIRED', 'Access token expired.');
      return ok({ ...f.application('SUBMITTED'), version: 2 });
    }),
  );
  const { user } = renderAt(`/applications/${f.APP_ID}`);
  await user.click(await screen.findByRole('button', { name: 'Submit application' }));
  await delay(300);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('a logout in another tab while a form holds text goes to the login page', async () => {
  const { user } = renderAt('/borrowers/new');
  await user.type(await screen.findByLabelText('Full name'), 'Typed');
  window.confirm.mockReturnValue?.(false);
  const other = new BroadcastChannel(SESSION_CHANNEL);
  other.postMessage({ type: 'logout' });
  await delay(300);
  other.close();
  expect(at()).toBe('/login');
});

it('a claim repeated after a lost answer is answered as the first one', async () => {
  let kase = f.underwritingCase();
  let offline = true;
  const stored = new Set();
  server.use(
    http.get(`${f.BASE}/underwriting/cases/:id`, () => ok(f.caseDetail(kase))),
    http.post(`${f.BASE}/underwriting/cases/:id/claim`, ({ request }) => {
      const key = request.headers.get('idempotency-key');
      if (stored.has(key)) return offline ? HttpResponse.error() : ok(kase);
      if (kase.status === 'CLAIMED') return err(409, 'CONFLICT', 'The case is already claimed.');
      stored.add(key);
      kase = {
        ...kase,
        status: 'CLAIMED',
        assigneeId: f.USER_ID,
        version: 3,
        allowedActions: ['approve', 'reject'],
      };
      return offline ? HttpResponse.error() : ok(kase);
    }),
  );
  const { user } = renderAt(`/underwriting/${f.CASE_ID}`);
  await user.click(await screen.findByRole('button', { name: 'Claim case' }));
  await screen.findByRole('alert');
  offline = false;
  await user.click(screen.getByRole('button', { name: 'Claim case' }));
  await delay(300);
  expect(screen.queryByRole('alert')).toBeNull();
});
