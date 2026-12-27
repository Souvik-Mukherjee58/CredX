// FP-13: an unused invitation stops working when its inviter is deactivated or may no longer grant its role.
import {
  createTestApp,
  registerOrg,
  addMember,
  bearer,
  unique,
  inviteToken,
  PASSWORD,
} from '../helpers/harness.js';

let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const API = '/api/v1';
/** An organization with a second owner, who invites. */
async function world(role = 'ORG_OWNER') {
  const o = await registerOrg(t.api());
  return { o, inviter: await addMember(t.api(), o.token, role) };
}
async function invite(token, role = 'AUDITOR', email = `inv-${unique()}@example.com`) {
  const r = await t.api().post(`${API}/auth/invitations`).set(bearer(token)).send({ email, role });
  expect(r.status).toBe(201);
  return { id: r.body.data.id, token: inviteToken(r), email };
}
const accept = (inv, password = PASSWORD) =>
  t
    .api()
    .post(`${API}/auth/invitations/accept`)
    .send({ token: inv.token, fullName: 'Late Example', password })
    .then((r) => r);
const change = (o, inviter, action, { body = {}, version = 1 } = {}) => {
  const method = action === 'role' ? 'patch' : 'post';
  const request = t.api()[method](`${API}/users/${inviter.userId}/${action}`);
  return request
    .set(bearer(o.token))
    .set('If-Match', `"${version}"`)
    .send(body)
    .then((r) => r);
};
const row = (inv) => t.admin('invitations').where({ id: inv.id }).first();

it("a deactivated inviter's unused invitations are revoked, audited, and stay so after a reactivation", async () => {
  const { o, inviter } = await world();
  const inv = await invite(inviter.token);
  const others = await invite(o.token);
  expect((await change(o, inviter, 'deactivate')).status).toBe(200);
  const refused = await accept(inv);
  expect([refused.status, refused.body.error.code]).toEqual([404, 'NOT_FOUND']);
  expect((await row(inv)).revoked_at).not.toBeNull();
  const events = await t.admin('audit_events').where({ action: 'invitation.revoked', entity_id: inv.id });
  expect(events).toHaveLength(1);
  expect(events[0].actor_id).toBe(o.session.user.id);
  expect((await change(o, inviter, 'reactivate', { version: 2 })).status).toBe(200);
  expect((await accept(inv)).status).toBe(404);
  expect((await accept(others)).status).toBe(201);
});

it.each([
  ['AUDITOR', { SENIOR_UNDERWRITER: 404, AUDITOR: 404 }],
  ['ORG_ADMIN', { SENIOR_UNDERWRITER: 404, AUDITOR: 201 }],
])('an owner who becomes %s keeps only the invitations they may still give', async (role, expected) => {
  const { o, inviter } = await world();
  const invitations = {};
  for (const name of Object.keys(expected)) invitations[name] = await invite(inviter.token, name);
  expect((await change(o, inviter, 'role', { body: { role } })).status).toBe(200);
  for (const [name, status] of Object.entries(expected))
    expect([name, (await accept(invitations[name])).status]).toEqual([name, status]);
});

it('an accepted invitation is left as it is', async () => {
  const { o, inviter } = await world('ORG_ADMIN');
  const inv = await invite(inviter.token);
  expect((await accept(inv)).status).toBe(201);
  expect((await change(o, inviter, 'deactivate')).status).toBe(200);
  expect((await row(inv)).revoked_at).toBeNull();
});

it('refuses when only the inviter changed: an API of the previous version does not revoke', async () => {
  const { inviter } = await world();
  const inv = await invite(inviter.token);
  await t.admin('memberships').where({ user_id: inviter.userId }).update({ status: 'DEACTIVATED' });
  expect((await accept(inv)).status).toBe(404);
});

it('accepting and deactivating at once: one goes first and the other sees it, never a deadlock', async () => {
  for (let i = 0; i < 8; i += 1) {
    const { o, inviter } = await world();
    const inv = await invite(inviter.token);
    const [accepted, removed] = await Promise.all([accept(inv), change(o, inviter, 'deactivate')]);
    expect(removed.status).toBe(200);
    const saved = await row(inv);
    expect([201, 404]).toContain(accepted.status);
    expect(Boolean(saved.accepted_at)).toBe(accepted.status === 201);
    expect(Boolean(saved.revoked_at)).toBe(accepted.status === 404);
  }
});

it('an acceptance that waits behind the deactivation is refused', async () => {
  const { o, inviter } = await world();
  const inv = await invite(inviter.token);
  const tx = await t.admin.transaction();
  await tx('memberships').where({ user_id: inviter.userId }).forUpdate();
  const waiting = accept(inv);
  await new Promise((r) => setTimeout(r, 800)); // past the password hash, at the inviter's row
  await tx('memberships').where({ user_id: inviter.userId }).update({ status: 'DEACTIVATED' });
  await tx.commit();
  expect((await waiting).status).toBe(404);
  expect(await t.admin('users').where({ email: inv.email })).toHaveLength(0);
  expect(o.orgId).toBeTruthy();
});
