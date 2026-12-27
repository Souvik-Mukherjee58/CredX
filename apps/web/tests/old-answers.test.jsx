// Answers that arrive out of order, and what is left on screen from the attempt before.
import { http, HttpResponse, delay } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import { renderAt, heading } from './render.jsx';
import { server } from './msw.js';
import * as f from './fixtures.js';

const ok = (d, status = 200) => HttpResponse.json(f.envelope(d), { status });
const err = (status, code, message) => HttpResponse.json(f.apiError(code, message), { status });
const gate = () => {
  let open;
  const wait = new Promise((r) => (open = r));
  return { wait, open };
};

it('borrower: a read that began before the save does not replace what was saved', async () => {
  let b = { ...f.borrower };
  const g = gate();
  let reads = 0;
  server.use(
    http.get(`${f.BASE}/borrowers/:id`, async () => {
      reads += 1;
      const seen = b; // the row as the database held it when the read ran
      if (reads === 2) await g.wait;
      return ok(seen);
    }),
    http.patch(`${f.BASE}/borrowers/:id`, async ({ request }) => {
      b = { ...b, ...(await request.json()), version: b.version + 1 };
      return ok(b);
    }),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
  await user.click(await screen.findByRole('link', { name: /Edit/ }));
  await user.type(await screen.findByLabelText('Full name'), ' Two');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await heading(`${f.borrower.fullName} Two`);
  g.open();
  await delay(600);
  expect(screen.getByRole('heading', { name: `${f.borrower.fullName} Two` })).toBeInTheDocument();
});

it('borrower: the next edit after that is saved', async () => {
  let b = { ...f.borrower };
  const g = gate();
  let reads = 0;
  server.use(
    http.get(`${f.BASE}/borrowers/:id`, async () => {
      reads += 1;
      const seen = b;
      if (reads === 2) await g.wait;
      return ok(seen);
    }),
    http.patch(`${f.BASE}/borrowers/:id`, async ({ request }) => {
      if (request.headers.get('if-match') !== `"${b.version}"`)
        return err(409, 'VERSION_MISMATCH', 'Changed.');
      b = { ...b, ...(await request.json()), version: b.version + 1 };
      return ok(b);
    }),
  );
  const { user } = renderAt(`/borrowers/${f.BORROWER_ID}`);
  await user.click(await screen.findByRole('link', { name: /Edit/ }));
  await user.type(await screen.findByLabelText('Full name'), ' Two');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await heading(`${f.borrower.fullName} Two`);
  g.open();
  await delay(100);
  await user.click(screen.getByRole('link', { name: /Edit/ }));
  await user.type(await screen.findByLabelText('Full name'), ' X');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await heading(`${f.borrower.fullName} Two X`);
  expect(b.version).toBe(3);
});

it('application: a read that began before the save does not replace what was saved', async () => {
  let a = f.application();
  const g = gate();
  let reads = 0;
  server.use(
    http.get(`${f.BASE}/loan-applications/:id`, async () => {
      reads += 1;
      const seen = a;
      if (reads === 2) await g.wait;
      return ok(seen);
    }),
    http.patch(`${f.BASE}/loan-applications/:id`, async ({ request }) => {
      a = { ...a, ...(await request.json()), version: a.version + 1 };
      return ok(a);
    }),
  );
  const { user } = renderAt(`/applications/${f.APP_ID}`);
  await user.click(await screen.findByRole('link', { name: /Edit/ }));
  const purpose = await screen.findByLabelText('Purpose');
  await user.clear(purpose);
  await user.type(purpose, 'Brand new purpose');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Brand new purpose');
  g.open();
  await delay(600);
  expect(screen.getByText('Brand new purpose')).toBeInTheDocument();
});

it('a search that fails after a newer one worked shows no error', async () => {
  const g = gate();
  let n = 0;
  server.use(
    http.post(`${f.BASE}/borrowers/search`, async () => {
      n += 1;
      if (n > 1) return ok([]);
      await g.wait;
      return err(422, 'BUSINESS_RULE_VIOLATION', 'Old search failed.');
    }),
  );
  const { user } = renderAt('/borrowers');
  const exact = await screen.findByLabelText(/Exact PAN/);
  await user.type(exact, 'ABCDE1234F');
  await user.click(screen.getByRole('button', { name: 'Find' }));
  await user.clear(exact);
  await user.type(exact, 'ABCDE1234G');
  await user.click(screen.getByRole('button', { name: 'Find' }));
  await screen.findByText('No borrower has this PAN or phone.');
  g.open();
  await delay(300);
  expect(screen.queryByText(/Old search failed/)).toBeNull();
});

it('after a password change, the next refused attempt no longer says "Password changed."', async () => {
  server.use(http.post(`${f.BASE}/auth/password`, () => new HttpResponse(null, { status: 204 })));
  const { user } = renderAt('/account');
  await user.type(await screen.findByLabelText('Current password'), 'old password here');
  await user.type(screen.getByLabelText('New password'), 'a new password 1');
  await user.type(screen.getByLabelText('New password again'), 'a new password 1');
  await user.click(screen.getByRole('button', { name: 'Change password' }));
  await screen.findByText(/Password changed/);
  await user.type(screen.getByLabelText('Current password'), 'a new password 1');
  await user.type(screen.getByLabelText('New password'), 'short');
  await user.click(screen.getByRole('button', { name: 'Change password' }));
  await delay(200);
  expect(screen.queryByText(/Password changed/)).toBeNull();
});

it('a new application without a borrower puts the focus on the first wrong field', async () => {
  const { user } = renderAt('/applications/new');
  await screen.findByLabelText('Borrower');
  await user.type(screen.getByLabelText('Amount (₹)'), '500000');
  await user.type(screen.getByLabelText('Tenure (months)'), '36');
  await user.type(screen.getByLabelText('Purpose'), 'Home');
  await user.click(screen.getByRole('button', { name: 'Create application' }));
  await delay(200);
  expect(screen.getByLabelText('Borrower')).toHaveFocus();
});

it('organization: a read that began before the save does not replace what was saved', async () => {
  let o = f.organization;
  const g = gate();
  let reads = 0;
  server.use(
    http.get(`${f.BASE}/organizations/current`, async () => {
      reads += 1;
      const seen = o;
      if (reads === 2) await g.wait;
      return ok(seen);
    }),
    http.patch(`${f.BASE}/organizations/current`, async ({ request }) => {
      o = { ...o, ...(await request.json()), version: o.version + 1 };
      return ok(o);
    }),
  );
  const { user, client } = renderAt('/settings/organization');
  await screen.findByLabelText('Display name');
  void client.invalidateQueries({ queryKey: ['organization'] });
  await waitFor(() => expect(reads).toBe(2));
  await user.type(screen.getByLabelText('Display name'), ' Two');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(client.getQueryData(['organization']).data.version).toBe(o.version));
  g.open();
  await delay(200);
  expect(client.getQueryData(['organization']).data.name).toBe(o.name);
});
