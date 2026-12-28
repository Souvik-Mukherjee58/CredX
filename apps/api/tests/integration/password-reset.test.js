// A forgotten password (FR-IAM-10): an operator creates a link with a script, the user sets a new password with it once.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import {
  addMember,
  bearer,
  createTestApp,
  inviteToken,
  PASSWORD,
  refreshCookie,
  registerOrg,
} from '../helpers/harness.js';
import { createDb } from '../../src/platform/db.js';
import { createResetToken, RESET_TTL_MS } from '../../src/modules/identity/password-reset.service.js';

const NEW_PASSWORD = 'another-long-secret-phrase';
const API = path.resolve(import.meta.dirname, '../..');
/** Free text of the operator, to find again where it belongs and nowhere else. */
const REQUEST = { operator: 'Operator Example', reason: 'Ticket 4711, called back' };

let offsetMs = 0;
const clock = { now: () => new Date(Date.now() + offsetMs) };
/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** The database as the operator's script uses it: the owner role, and in no tenant. @type {import('knex').Knex} */
let owner;
beforeAll(async () => {
  t = await createTestApp({}, clock);
  owner = createDb(process.env.MIGRATION_DATABASE_URL ?? '', 2);
});
afterEach(() => {
  offsetMs = 0;
});
afterAll(async () => {
  await owner.destroy();
  await t.close();
});

/** @param {string} email */
const linkFor = async (email) => (await createResetToken({ db: owner, clock }, { email, ...REQUEST })).token;
/** @param {string} token @param {string} [newPassword] */
const reset = (token, newPassword = NEW_PASSWORD) =>
  t.api().post('/api/v1/auth/password-reset/confirm').send({ token, newPassword });
/** @param {string} email @param {string} password */
const login = (email, password) => t.api().post('/api/v1/auth/login').send({ email, password });
/** @param {string} token */
const readStatus = async (token) =>
  (await t.api().get('/api/v1/organizations/current').set(bearer(token))).status;
/** What tells one refusal from another. @param {import('supertest').Response} res */
const said = (res) => [res.status, res.body.error.code, res.body.error.message, res.body.error.details];

describe('a reset link', () => {
  it('sets the new password, ends every session everywhere, and logs nobody in', async () => {
    const [a, b] = [await registerOrg(t.api()), await registerOrg(t.api())];
    const invited = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(b.token))
      .send({ email: a.email, role: 'AUDITOR' });
    const joined = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token: inviteToken(invited), password: PASSWORD });

    const res = await reset(await linkFor(a.email));

    expect([res.status, res.text, refreshCookie(res)]).toEqual([204, '', undefined]);
    expect([await readStatus(a.token), await readStatus(joined.body.data.accessToken)]).toEqual([401, 401]);
    expect(await readStatus(b.token)).toBe(200);
    expect((await login(a.email, PASSWORD)).status).toBe(401);
    const slug = { organizationSlug: a.slug };
    const again = await t
      .api()
      .post('/api/v1/auth/login')
      .send({ email: a.email, password: NEW_PASSWORD, ...slug });
    expect(again.status).toBe(200);
  });

  it('clears the lockout', async () => {
    const o = await registerOrg(t.api());
    for (let i = 0; i < 5; i += 1) await login(o.email, 'not-the-password-1');
    expect((await login(o.email, PASSWORD)).status).toBe(401);
    expect((await reset(await linkFor(o.email))).status).toBe(204);
    expect((await login(o.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('gives one and the same answer when it is unknown, damaged, used, replaced or expired', async () => {
    const o = await registerOrg(t.api());
    const replaced = await linkFor(o.email);
    const used = await linkFor(o.email);
    expect((await reset(used)).status).toBe(204);
    const expired = await linkFor(o.email);
    const refusals = [await reset('A'.repeat(43)), await reset(''), await reset(used), await reset(replaced)];
    offsetMs = RESET_TTL_MS;
    refusals.push(await reset(expired));
    expect(said(refusals[0]).slice(0, 2)).toEqual([404, 'NOT_FOUND']);
    for (const r of refusals) expect(said(r)).toEqual(said(refusals[0]));
    expect((await login(o.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('works until its last moment', async () => {
    const o = await registerOrg(t.api());
    const link = await linkFor(o.email);
    offsetMs = RESET_TTL_MS - 2000;
    expect((await reset(link)).status).toBe(204);
  });

  it('is not spent by a password the policy refuses, and that answer says nothing about the link', async () => {
    const o = await registerOrg(t.api());
    const link = await linkFor(o.email);
    const common = await reset(link, 'passwordpassword');
    expect([common.status, common.body.error.details[0].path]).toEqual([400, 'newPassword']);
    expect(said(await reset('A'.repeat(43), 'passwordpassword'))).toEqual(said(common));
    expect((await reset(link, 'short')).status).toBe(400);
    expect((await reset(link, o.email)).status).toBe(400);
    expect((await reset(link)).status).toBe(204);
  });

  it('does not work for a member who was deactivated after it was created, nor can one be created', async () => {
    const o = await registerOrg(t.api());
    const m = await addMember(t.api(), o.token, 'AUDITOR');
    const link = await linkFor(m.email);
    await t.admin('memberships').where({ user_id: m.userId }).update({ status: 'DEACTIVATED' });
    expect((await reset(link)).status).toBe(404);
    await expect(linkFor(m.email)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(linkFor('nobody@example.com')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await t.admin('memberships').where({ user_id: m.userId }).update({ status: 'ACTIVE' });
    await t.admin('users').where({ id: m.userId }).update({ status: 'DISABLED' });
    expect((await reset(link)).status).toBe(404);
  });

  it('stops working when its user changes the password in the ordinary way', async () => {
    const o = await registerOrg(t.api());
    const link = await linkFor(o.email);
    await t
      .api()
      .post('/api/v1/auth/password')
      .set({ ...bearer(o.token), 'X-CSRF': '1' })
      .send({ currentPassword: PASSWORD, newPassword: `${NEW_PASSWORD}-2` })
      .expect(204);
    expect((await reset(link)).status).toBe(404);
    expect((await login(o.email, `${NEW_PASSWORD}-2`)).status).toBe(200);
  });
});

describe('a reset at the same moment as something else', () => {
  it('two uses of one link: one succeeds, and its password is the one that works', async () => {
    const o = await registerOrg(t.api());
    const link = await linkFor(o.email);
    const passwords = ['first-new-long-password', 'second-new-long-password'];
    const results = await Promise.all(passwords.map((p) => reset(link, p)));
    expect(results.map((r) => r.status).sort()).toEqual([204, 404]);
    for (const [i, p] of passwords.entries())
      expect((await login(o.email, p)).status).toBe(results[i].status === 204 ? 200 : 401);
  });

  it('two links created at once: one works', async () => {
    const o = await registerOrg(t.api());
    const links = await Promise.all([linkFor(o.email), linkFor(o.email)]);
    const statuses = [(await reset(links[0])).status, (await reset(links[1])).status];
    expect(statuses.sort()).toEqual([204, 404]);
  });

  it('a login with the old password leaves no session behind', async () => {
    for (let round = 0; round < 5; round += 1) {
      const o = await registerOrg(t.api());
      const link = await linkFor(o.email);
      const [done, raced] = await Promise.all([reset(link), login(o.email, PASSWORD)]);
      expect(done.status).toBe(204);
      expect([200, 401]).toContain(raced.status);
      if (raced.status === 200) expect(await readStatus(raced.body.data.accessToken)).toBe(401);
    }
  });

  it('an ordinary password change: the link wins or is refused, and one password works', async () => {
    for (let round = 0; round < 5; round += 1) {
      const o = await registerOrg(t.api());
      const link = await linkFor(o.email);
      const change = t
        .api()
        .post('/api/v1/auth/password')
        .set({ ...bearer(o.token), 'X-CSRF': '1' })
        .send({ currentPassword: PASSWORD, newPassword: `${NEW_PASSWORD}-2` });
      const [done, changed] = await Promise.all([reset(link), change]);
      const works = {
        reset: (await login(o.email, NEW_PASSWORD)).status === 200,
        change: (await login(o.email, `${NEW_PASSWORD}-2`)).status === 200,
      };
      // Whichever committed first, the other was refused: the change ends the link, the reset ends the old password.
      expect(works).toEqual({ reset: done.status === 204, change: changed.status === 204 });
      expect([works.reset, works.change].filter(Boolean)).toHaveLength(1);
    }
  });
});

describe('who may create a link, and what is kept of it', () => {
  it('there is no route, and the database refuses the API role', async () => {
    const paths = t.routes.map((r) => r.path).filter((p) => p.includes('reset'));
    expect(paths).toEqual(['/auth/password-reset/confirm']);
    const o = await registerOrg(t.api());
    const asApi = createResetToken({ db: t.stores.db, clock }, { email: o.email, ...REQUEST });
    await expect(asApi).rejects.toThrow(/permission denied for table password_reset_tokens/);
  });

  it('is audited with operator and reason in the platform chain, and without them in the organization', async () => {
    const o = await registerOrg(t.api());
    const link = await linkFor(o.email);
    await reset(link).expect(204);
    const events = await t
      .admin('audit_events')
      .where({ entity_id: o.session.user.id })
      .whereLike('action', 'user.password_reset%')
      .orderBy('at');
    const seen = events.map((e) => [e.action, e.organization_id, e.after?.operator, e.after?.reason]);
    expect(seen).toHaveLength(4);
    expect(seen).toEqual(
      expect.arrayContaining([
        ['user.password_reset_link_created', null, REQUEST.operator, REQUEST.reason],
        ['user.password_reset_link_created', o.orgId, undefined, undefined],
        ['user.password_reset', null, undefined, undefined],
        ['user.password_reset', o.orgId, undefined, undefined],
      ]),
    );
    const row = await t.admin('password_reset_tokens').where({ user_id: o.session.user.id }).first();
    expect([row.created_by, row.reason]).toEqual([REQUEST.operator, REQUEST.reason]);
    const kept = JSON.stringify([events, row]) + t.logs.join('\n');
    for (const secret of [link, NEW_PASSWORD, PASSWORD]) expect(kept).not.toContain(secret);
  });

  it('has the strict limit of a login, per address', async () => {
    const now = new Date(); // stands still, so that all requests count in one minute
    const strict = await createTestApp(
      { AUTH_RATE_LIMIT_PER_MINUTE: '3', TRUST_PROXY_HOPS: '1' },
      { now: () => now },
    );
    const address = `10.${Array.from(randomBytes(3)).join('.')}`; // its own: the limit counts what other tests sent
    try {
      const statuses = [];
      const send = () =>
        strict.api().post('/api/v1/auth/password-reset/confirm').set('X-Forwarded-For', address).send({});
      for (let i = 0; i < 4; i += 1) statuses.push((await send()).status);
      expect(statuses).toEqual([400, 400, 400, 429]);
    } finally {
      await strict.close();
    }
  });
});

describe('scripts/password-reset-link.js', () => {
  /** @param {string[]} args @param {Record<string, string>} [env] */
  const run = (args, env = {}) =>
    spawnSync(process.execPath, ['scripts/password-reset-link.js', ...args], {
      cwd: API,
      env: { ...process.env, NODE_OPTIONS: '', ...env },
      encoding: 'utf8',
    });

  it('prints a link that works, once and only on its standard output', async () => {
    const o = await registerOrg(t.api());
    const r = run(['--email', o.email, '--operator', REQUEST.operator, '--reason', REQUEST.reason]);
    expect([r.status, r.stderr]).toEqual([0, '']);
    const links = [...r.stdout.matchAll(/http:\/\/localhost:5173\/password-reset#token=([\w-]{43})/g)];
    expect(links).toHaveLength(1);
    expect((await reset(links[0][1])).status).toBe(204);
  });

  it.each([
    ['no operator', ['--email', 'a@example.com', '--reason', 'x'], 'usage:'],
    ['an empty reason', ['--email', 'a@example.com', '--operator', 'x', '--reason', ' '], 'usage:'],
    ['an unknown option', ['--force'], 'usage:'],
    ['no email address', ['--email', 'x', '--operator', 'x', '--reason', 'x'], 'not an email address'],
    ['an unknown user', ['--email', 'no@example.com', '--operator', 'x', '--reason', 'x'], 'No user with'],
  ])('refuses %s and prints no link', (_name, args, message) => {
    const r = run(args);
    expect([r.status, r.stdout]).toEqual([2, '']);
    expect(r.stderr).toContain(message);
  });

  it('says so when the database cannot be reached', () => {
    const r = run(['--email', 'a@example.com', '--operator', 'x', '--reason', 'x'], {
      MIGRATION_DATABASE_URL: 'postgres://nobody:x@127.0.0.1:1/none',
    });
    expect([r.status, r.stdout.includes('#token=')]).toEqual([1, false]);
    expect(r.stderr).toContain('cannot be reached');
  });
});
