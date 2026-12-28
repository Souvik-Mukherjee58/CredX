// Invitations and member changes made at the same moment, or after the caller's own access changed.
import {
  createTestApp,
  registerOrg,
  addMember,
  bearer,
  unique,
  seedLending,
  createApplication,
  PASSWORD,
} from '../helpers/harness.js';
import { SCORE } from '../helpers/underwriting.js';
import { lockWaiter } from '../helpers/waits.js';

let t, o;
beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
});
afterAll(() => t.close());
const invite = (token, body) => t.api().post('/api/v1/auth/invitations').set(bearer(token)).send(body);
const change = (method, token, path, body = {}) =>
  t.api()[method](`/api/v1/users/${path}`).set(bearer(token)).set('If-Match', '"1"').send(body);

it('six invitations of one person at once each succeed, and one stays valid', async () => {
  for (let i = 0; i < 4; i += 1) {
    const email = `p-${unique()}@example.com`;
    const rs = await Promise.all(
      Array.from({ length: 6 }, () => invite(o.token, { email, role: 'AUDITOR' })),
    );
    expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    const open = await t.admin('invitations').where({ email, revoked_at: null });
    expect(open).toHaveLength(1);
  }
});

it('an expired invitation of a higher role does not stop an admin from inviting', async () => {
  const admin = await addMember(t.api(), o.token, 'ORG_ADMIN');
  const email = `x-${unique()}@example.com`;
  const first = await invite(o.token, { email, role: 'SENIOR_UNDERWRITER' });
  await t.admin.raw(
    "UPDATE invitations SET created_at = now() - interval '80 hours', expires_at = now() - interval '9 hours' WHERE id = ?",
    [first.body.data.id],
  );
  const r = await invite(admin.token, { email, role: 'CREDIT_ANALYST' });
  expect(r.status).toBe(201);
});

it('an owner deactivated while their own role grant waits does not get to finish it', async () => {
  const g = await registerOrg(t.api());
  const hostile = await addMember(t.api(), g.token, 'ORG_OWNER');
  const friend = await addMember(t.api(), g.token, 'AUDITOR');
  const tx = await t.admin.transaction();
  await tx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 7262019003))', [g.orgId]); // another member change is running
  const removal = change('post', g.token, `${hostile.userId}/deactivate`).then((r) => r);
  await new Promise((r) => setTimeout(r, 300));
  const grant = change('patch', hostile.token, `${friend.userId}/role`, { role: 'ORG_OWNER' }).then((r) => r);
  await new Promise((r) => setTimeout(r, 300));
  await tx.commit();
  const [a, b] = await Promise.all([removal, grant]);
  expect(a.status).toBe(200);
  expect([b.status, b.body.error?.code]).toEqual([403, 'FORBIDDEN']);
});

it('a login that overlaps a deactivation gives no session, also not after a reactivation', async () => {
  const m = await addMember(t.api(), o.token, 'UNDERWRITER');
  // The deactivation has done its work and waits to write its audit event, as it does behind any other audited change.
  const hold = await t.admin.transaction();
  await hold('audit_chain_heads').where({ chain_key: o.orgId }).forUpdate();
  const removal = change('post', o.token, `${m.userId}/deactivate`).then((r) => r);
  await lockWaiter(t.admin, ['transactionid', 'tuple']);
  const login = t
    .api()
    .post('/api/v1/auth/login')
    .send({ email: m.email, password: PASSWORD })
    .then((r) => r);
  await new Promise((r) => setTimeout(r, 700)); // the login finishes here, or waits for the deactivation
  await hold.commit();
  expect([(await removal).status, (await login).status]).toEqual([200, 401]);
  expect(await t.admin('refresh_tokens').where({ user_id: m.userId, revoked_at: null })).toEqual([]);
});

it.each([
  ['actions/submit', {}],
  ['actions/withdraw', { reason: 'Customer left' }],
  ['assessment', SCORE],
])('%s that waits behind the loss of its permission is refused', async (path, body) => {
  const m = await addMember(t.api(), o.token, 'CREDIT_ANALYST');
  const seed = await seedLending(
    t.api(),
    o.token,
    `ROLE${'ABCDEFGH'[Math.floor(Math.random() * 8)]}${String(Date.now()).slice(-4)}F`,
  );
  const app = await createApplication(t.api(), o.token, seed);
  let version = 1;
  if (path === 'assessment') {
    version = 2;
    await t
      .api()
      .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
      .set({ ...bearer(o.token), 'If-Match': '"1"' })
      .send({});
  }
  const auditor = await t.admin('roles').where({ name: 'AUDITOR' }).first('id');
  const demotion = await t.admin.transaction();
  await demotion('memberships').where({ user_id: m.userId }).update({ role_id: auditor.id, version: 2 });
  const action = t
    .api()
    .post(`/api/v1/loan-applications/${app.id}/${path}`)
    .set({ ...bearer(m.token), 'If-Match': `"${version}"` })
    .send(body)
    .then((r) => r);
  await lockWaiter(t.admin, ['transactionid', 'tuple']);
  await demotion.commit();
  expect((await action).status).toBe(403);
});
