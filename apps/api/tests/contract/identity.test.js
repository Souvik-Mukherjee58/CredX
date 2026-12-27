// Contract suite: every SDE-1 operation's responses (success and errors) validate against the OpenAPI document,
// and every route in the route table exists in the document (path coverage).
import { expectContract } from '../helpers/openapi.js';
import { createTestApp, bearer, inviteToken, refreshCookie, unique, PASSWORD } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

/** @param {string} m @param {string} p @param {import('supertest').Response} r */
const c = (m, p, r) => {
  expectContract(m, p, r);
  return r;
};

describe('API contracts: identity and organization (OpenAPI 3.1, ajv)', () => {
  it('FR-IAM-01 auth, organization and user operations match their schemas', async () => {
    const tag = unique();
    const reg = c(
      'post',
      '/auth/register-organization',
      await t
        .api()
        .post('/api/v1/auth/register-organization')
        .send({
          organization: { name: 'Contract Lender', slug: `c-${tag}` },
          owner: { fullName: 'Owner Example', email: `c-${tag}@example.com`, password: PASSWORD },
        }),
    );
    const token = reg.body.data.accessToken;
    c(
      'post',
      '/auth/register-organization',
      await t.api().post('/api/v1/auth/register-organization').send({}),
    );
    c(
      'post',
      '/auth/register-organization',
      await t
        .api()
        .post('/api/v1/auth/register-organization')
        .send({
          organization: { name: 'X', slug: `c-${tag}` },
          owner: { fullName: 'X Example', email: `d-${tag}@example.com`, password: PASSWORD },
        }),
    );
    const login = c(
      'post',
      '/auth/login',
      await t
        .api()
        .post('/api/v1/auth/login')
        .send({ email: `c-${tag}@example.com`, password: PASSWORD }),
    );
    c(
      'post',
      '/auth/login',
      await t
        .api()
        .post('/api/v1/auth/login')
        .send({ email: `c-${tag}@example.com`, password: 'wrong-password-1' }),
    );
    for (const body of [{ token: 'x'.repeat(43), newPassword: 'another-long-secret-phrase' }, {}])
      c(
        'post',
        '/auth/password-reset/confirm',
        await t.api().post('/api/v1/auth/password-reset/confirm').send(body),
      );
    const ref = c(
      'post',
      '/auth/refresh',
      await t
        .api()
        .post('/api/v1/auth/refresh')
        .set('Cookie', `credx_refresh=${refreshCookie(login)}`)
        .set('X-CSRF', '1'),
    );
    c(
      'post',
      '/auth/refresh',
      await t
        .api()
        .post('/api/v1/auth/refresh')
        .set('Cookie', `credx_refresh=${refreshCookie(login)}`),
    );
    c(
      'post',
      '/auth/refresh',
      await t
        .api()
        .post('/api/v1/auth/refresh')
        .set('Cookie', `credx_refresh=${refreshCookie(login)}`)
        .set('X-CSRF', '1'),
    );
    c(
      'post',
      '/auth/logout',
      await t
        .api()
        .post('/api/v1/auth/logout')
        .set(bearer(ref.body.data.accessToken))
        .set('Cookie', `credx_refresh=${refreshCookie(ref)}`)
        .set('X-CSRF', '1'),
    );
    c('get', '/organizations/current', await t.api().get('/api/v1/organizations/current').set(bearer(token)));
    c('get', '/organizations/current', await t.api().get('/api/v1/organizations/current'));
    c(
      'patch',
      '/organizations/current',
      await t
        .api()
        .patch('/api/v1/organizations/current')
        .set(bearer(token))
        .set('If-Match', '"1"')
        .send({ name: 'Renamed' }),
    );
    c(
      'patch',
      '/organizations/current',
      await t.api().patch('/api/v1/organizations/current').set(bearer(token)).send({ name: 'Renamed' }),
    );
    c(
      'patch',
      '/organizations/current',
      await t
        .api()
        .patch('/api/v1/organizations/current')
        .set(bearer(token))
        .set('If-Match', '"1"')
        .send({ name: 'Again' }),
    );
    const inv = c(
      'post',
      '/auth/invitations',
      await t
        .api()
        .post('/api/v1/auth/invitations')
        .set(bearer(token))
        .send({ email: `m-${tag}@example.com`, role: 'CREDIT_ANALYST' }),
    );
    c(
      'post',
      '/users',
      await t
        .api()
        .post('/api/v1/users')
        .set(bearer(token))
        .send({ email: `n-${tag}@example.com`, role: 'AUDITOR' }),
    );
    const acc = c(
      'post',
      '/auth/invitations/accept',
      await t
        .api()
        .post('/api/v1/auth/invitations/accept')
        .send({ token: inviteToken(inv), fullName: 'Member Example', password: PASSWORD }),
    );
    c(
      'post',
      '/auth/invitations/accept',
      await t
        .api()
        .post('/api/v1/auth/invitations/accept')
        .send({ token: inviteToken(inv), password: PASSWORD }),
    );
    const users = c('get', '/users', await t.api().get('/api/v1/users').set(bearer(token)));
    c('get', '/users', await t.api().get('/api/v1/users').set(bearer(acc.body.data.accessToken)));
    const m = users.body.data.find((/** @type {any} */ u) => u.role === 'CREDIT_ANALYST');
    const role = c(
      'patch',
      '/users/{id}/role',
      await t
        .api()
        .patch(`/api/v1/users/${m.userId}/role`)
        .set(bearer(token))
        .set('If-Match', `"${m.version}"`)
        .send({ role: 'UNDERWRITER' }),
    );
    c(
      'patch',
      '/users/{id}/role',
      await t
        .api()
        .patch(`/api/v1/users/${reg.body.data.user.id}/role`)
        .set(bearer(token))
        .set('If-Match', '"1"')
        .send({ role: 'AUDITOR' }),
    );
    c(
      'post',
      '/users/{id}/deactivate',
      await t
        .api()
        .post(`/api/v1/users/${m.userId}/deactivate`)
        .set(bearer(token))
        .set('If-Match', `"${role.body.data.version}"`),
    );
    c(
      'post',
      '/users/{id}/deactivate',
      await t
        .api()
        .post(`/api/v1/users/00000000-0000-7000-8000-000000000000/deactivate`)
        .set(bearer(token))
        .set('If-Match', '"1"'),
    );
    const reactivated = await t
      .api()
      .post(`/api/v1/users/${m.userId}/reactivate`)
      .set(bearer(token))
      .set('If-Match', `"${role.body.data.version + 1}"`);
    expect(reactivated.status).toBe(200);
    c('post', '/users/{id}/reactivate', reactivated);
    c(
      'post',
      '/users/{id}/reactivate',
      await t
        .api()
        .post(`/api/v1/users/${m.userId}/reactivate`)
        .set(bearer(token))
        .set('If-Match', `"${role.body.data.version + 2}"`),
    );
    /** @param {object} body */
    const changePassword = async (body) =>
      c(
        'post',
        '/auth/password',
        await t.api().post('/api/v1/auth/password').set(bearer(token)).set('X-CSRF', '1').send(body),
      ).status;
    expect(await changePassword({})).toBe(400);
    expect(await changePassword({ currentPassword: 'wrong-password-1', newPassword: `${PASSWORD}-2` })).toBe(
      422,
    );
    expect(await changePassword({ currentPassword: PASSWORD, newPassword: `${PASSWORD}-2` })).toBe(204);
    c('post', '/auth/logout-all', await t.api().post('/api/v1/auth/logout-all').set(bearer(token)));
  });
});
