// A change is saved once the API has answered it: the read that follows may take as long as it likes. Until it ends the
// page is usable, and leaving it asks nothing.
import { http, HttpResponse, delay } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { server } from './msw.js';
import * as f from './fixtures.js';

const ok = (d) => HttpResponse.json(f.envelope(d));
let saved;
beforeEach(() => (saved = false));

/** `path` answers until the change is saved; from then on it never does. */
const readsUntilSaved = (path, answer) =>
  http.get(`${f.BASE}${path}`, async () => {
    if (saved) await delay('infinite');
    return answer();
  });
const saves = (method, path, record) =>
  http[method](`${f.BASE}${path}`, () => {
    saved = true;
    return ok(record);
  });

async function leavesWithoutQuestion(user) {
  window.confirm.mockClear();
  await user.click(screen.getByRole('link', { name: 'Dashboard' }));
  await heading('Dashboard');
  expect(window.confirm).not.toHaveBeenCalled();
}

it('after a submitted application', async () => {
  server.use(
    readsUntilSaved('/loan-applications/:id', () => ok(f.application())),
    saves('post', '/loan-applications/:id/actions/submit', {
      ...f.application('SUBMITTED'),
      version: 2,
      allowedActions: ['withdraw'],
    }),
  );
  const { user } = renderAt(`/applications/${f.APP_ID}`);
  await user.click(await screen.findByRole('button', { name: 'Submit application' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Submit application' })).toBeNull());
  expect(screen.getByRole('button', { name: 'Withdraw' })).toBeEnabled();
  await leavesWithoutQuestion(user);
});

it('after a claimed case', async () => {
  const claimed = {
    ...f.underwritingCase(),
    status: 'CLAIMED',
    assigneeId: f.USER_ID,
    version: 3,
    allowedActions: ['approve'],
  };
  server.use(
    readsUntilSaved('/underwriting/cases/:id', () => ok(f.caseDetail())),
    saves('post', '/underwriting/cases/:id/claim', claimed),
  );
  const { user } = renderAt(`/underwriting/${f.CASE_ID}`, { role: 'UNDERWRITER' });
  await user.click(await screen.findByRole('button', { name: 'Claim case' }));
  await screen.findByRole('button', { name: 'Record decision' });
  await leavesWithoutQuestion(user);
});

it('after a changed role', async () => {
  const member = f.member();
  server.use(
    readsUntilSaved('/users', () => HttpResponse.json(f.page([member]))),
    saves('patch', '/users/:id/role', { ...member, role: 'AUDITOR', version: member.version + 1 }),
  );
  const { user } = renderAt('/settings/users');
  await user.selectOptions(await screen.findByLabelText(/New role for/), 'AUDITOR');
  await user.click(screen.getByRole('button', { name: 'Change role' }));
  await waitFor(() => expect(saved).toBe(true));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Change role' })).toBeEnabled());
  await leavesWithoutQuestion(user);
});

it('after a changed approval limit', async () => {
  server.use(
    readsUntilSaved('/loan-products', () => HttpResponse.json(f.page([f.product]))),
    saves('patch', '/loan-products/:id', {
      ...f.product,
      makerApprovalLimit: null,
      version: f.product.version + 1,
    }),
  );
  const { user } = renderAt('/products');
  await screen.findByRole('option', { name: 'PL-1 Personal loan' });
  await user.selectOptions(screen.getByLabelText('Product'), f.PRODUCT_ID);
  await user.type(screen.getByLabelText('Limit (₹)'), '60000');
  await user.click(screen.getByRole('button', { name: 'Save limit' }));
  await waitFor(() => expect(saved).toBe(true));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save limit' })).toBeEnabled());
  await leavesWithoutQuestion(user);
});

it('after an uploaded file', async () => {
  server.use(
    readsUntilSaved('/borrowers/:id/documents', () => HttpResponse.json(f.page([]))),
    saves('post', '/borrowers/:id/documents', {}),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
  const file = new File(['%PDF-1.4'], 's.pdf', { type: 'application/pdf' });
  await user.upload(await screen.findByLabelText(/Statement/), file);
  await user.click(screen.getByRole('button', { name: 'Upload' }));
  await waitFor(() => expect(saved).toBe(true));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Upload' })).toBeEnabled());
  await leavesWithoutQuestion(user);
});
