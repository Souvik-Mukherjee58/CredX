// Idempotency-Key (NFR-FIN-03, 08 "Idempotency and concurrency"). Data is SYNTHETIC.
import { inOrgTx } from '../../src/platform/db.js';
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  inr,
  unique,
  addMember,
} from '../helpers/harness.js';
import { recordResponse, requestHash } from '../../src/platform/idempotency.js';
import { runWithContext } from '../../src/platform/context.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {Awaited<ReturnType<typeof registerOrg>>} */
let o;
/** @type {Awaited<ReturnType<typeof seedLending>>} */
let seed;

beforeAll(async () => {
  t = await createTestApp();
  o = await registerOrg(t.api());
  seed = await seedLending(t.api(), o.token, 'IDEMA1234F');
});
afterAll(() => t.close());

const body = (amountMinor = '50000000') => ({
  borrowerId: seed.borrower.id,
  productId: seed.product.id,
  amount: inr(amountMinor),
  tenureMonths: 36,
  purpose: 'Idempotency check',
});
/** @param {string} key @param {unknown} payload @param {string} [token] */
const create = (key, payload, token = o.token) =>
  t.api().post('/api/v1/loan-applications').set(bearer(token)).set('Idempotency-Key', key).send(payload);
const applicationsCount = async () =>
  Number(
    (await t.admin('loan_applications').where({ organization_id: o.orgId }).count({ n: '*' }).first())?.n,
  );

describe('NFR-FIN-03 Idempotency-Key', () => {
  it('replays the stored response for the same key and request, with no second side effect', async () => {
    const key = `key-${unique()}`;
    const before = await applicationsCount();
    const first = await create(key, body());
    const second = await create(key, body());
    expect(first.status).toBe(201);
    expect([second.status, second.headers['idempotent-replayed'], second.headers.etag]).toEqual([
      201,
      'true',
      '"1"',
    ]);
    expect(second.body.data).toEqual(first.body.data);
    expect(await applicationsCount()).toBe(before + 1);
  });

  it('refuses the same key with a different request: 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const key = `key-${unique()}`;
    expect((await create(key, body('50000000'))).status).toBe(201);
    const reused = await create(key, body('60000000'));
    expect([reused.status, reused.body.error.code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
  });

  it('race: ten parallel requests with one key create exactly one application', async () => {
    const key = `key-${unique()}`;
    const before = await applicationsCount();
    const results = await Promise.all(Array.from({ length: 10 }, () => create(key, body())));
    const statuses = results.map((r) => r.status);
    expect(statuses.every((s) => s === 201 || s === 409)).toBe(true);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.error.code === 'CONFLICT')).toBe(true);
    const ids = new Set(results.filter((r) => r.status === 201).map((r) => r.body.data.id));
    expect(ids.size).toBe(1);
    expect(await applicationsCount()).toBe(before + 1);
  });

  it('keys are scoped to the organization', async () => {
    const other = await registerOrg(t.api());
    const otherSeed = await seedLending(t.api(), other.token, 'IDEMB1234F');
    const key = `key-${unique()}`;
    expect((await create(key, body())).status).toBe(201);
    const theirs = await t
      .api()
      .post('/api/v1/loan-applications')
      .set(bearer(other.token))
      .set('Idempotency-Key', key)
      .send({ ...body(), borrowerId: otherSeed.borrower.id, productId: otherSeed.product.id });
    expect([theirs.status, theirs.headers['idempotent-replayed']]).toEqual([201, undefined]);
  });

  it('keys are scoped to the user, so another member never gets my stored response', async () => {
    const analyst = await addMember(t.api(), o.token, 'CREDIT_ANALYST');
    const key = `key-${unique()}`;
    expect((await create(key, body())).status).toBe(201);
    const theirs = await create(key, body(), analyst.token);
    expect([theirs.status, theirs.body.error?.code]).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
  });

  it('a failed request records nothing, so the same key can be used again', async () => {
    const key = `key-${unique()}`;
    const bad = await create(key, body('1'));
    expect(bad.status).toBe(422);
    expect(await t.admin('idempotency_keys').where({ organization_id: o.orgId, key })).toHaveLength(0);
    expect((await create(key, body())).status).toBe(201);
  });

  it('an expired record is replaced by the next request', async () => {
    const key = `key-${unique()}`;
    expect((await create(key, body('50000000'))).status).toBe(201);
    await t
      .admin('idempotency_keys')
      .where({ organization_id: o.orgId, key })
      .update({
        created_at: new Date(Date.now() - 49 * 3600e3),
        expires_at: new Date(Date.now() - 25 * 3600e3),
      });
    const again = await create(key, body('60000000'));
    expect([again.status, again.headers['idempotent-replayed']]).toEqual([201, undefined]);
  });

  it('rejects a malformed key with 400 and works without a key', async () => {
    expect((await create('short', body())).status).toBe(400);
    const plain = await t.api().post('/api/v1/loan-applications').set(bearer(o.token)).send(body());
    expect(plain.status).toBe(201);
  });

  it('replays a state action (submit) without a second transition', async () => {
    const app = (await create(`key-${unique()}`, body())).body.data;
    const key = `key-${unique()}`;
    const submit = () =>
      t
        .api()
        .post(`/api/v1/loan-applications/${app.id}/actions/submit`)
        .set(bearer(o.token))
        .set('If-Match', '"1"')
        .set('Idempotency-Key', key)
        .send({});
    const first = await submit();
    const replay = await submit();
    expect([first.status, replay.status, replay.headers['idempotent-replayed']]).toEqual([200, 200, 'true']);
    const history = await t
      .admin('application_state_history')
      .where({ application_id: app.id, action: 'submit' });
    expect(history).toHaveLength(1);
  });

  it('deactivating and reactivating a member are idempotent too', async () => {
    const member = await addMember(t.api(), o.token, 'AUDITOR');
    /** @param {string} verb @param {string} key @param {number} version */
    const act = (verb, key, version) =>
      t
        .api()
        .post(`/api/v1/users/${member.userId}/${verb}`)
        .set({ ...bearer(o.token), 'Idempotency-Key': key, 'If-Match': `"${version}"` });
    for (const [verb, version] of /** @type {[string, number][]} */ ([
      ['deactivate', 1],
      ['reactivate', 2],
    ])) {
      const key = `${verb}-${unique()}`;
      const first = await act(verb, key, version);
      const again = await act(verb, key, version);
      expect([first.status, again.status]).toEqual([200, 200]);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(again.body.data).toEqual(first.body.data);
      expect(again.headers.etag).toBe(first.headers.etag);
    }
    const events = await t
      .admin('audit_events')
      .where({ organization_id: o.orgId })
      .whereIn('action', ['user.deactivated', 'user.reactivated']);
    expect(events).toHaveLength(2);
  });

  it('borrower and product creation are idempotent too', async () => {
    const key = `key-${unique()}`;
    const borrower = () =>
      t.api().post('/api/v1/borrowers').set(bearer(o.token)).set('Idempotency-Key', key).send({
        type: 'INDIVIDUAL',
        fullName: 'Idem Example',
        dateOfBirth: '1990-02-02',
        pan: 'IDEMC1234F',
        employmentType: 'SALARIED',
      });
    const a = await borrower();
    const b = await borrower();
    expect([a.status, b.status, b.body.data.id]).toEqual([201, 201, a.body.data.id]);
  });

  it('recordResponse is a no-op without a key, once stored, and refuses a live record that appeared meanwhile', async () => {
    const key = `key-${unique()}`;
    const pending = { key, hash: requestHash('POST', '/x', {}), status: 201, stored: false };
    await inOrgTx(t.stores.db, o.orgId, (tx) => recordResponse(tx, o.orgId, { a: 1 }));
    await runWithContext({ requestId: 'r1', idempotency: pending }, () =>
      inOrgTx(t.stores.db, o.orgId, (tx) => recordResponse(tx, o.orgId, { version: 3 })),
    );
    expect(pending.stored).toBe(true);
    await runWithContext({ requestId: 'r1', idempotency: pending }, () =>
      inOrgTx(t.stores.db, o.orgId, (tx) => recordResponse(tx, o.orgId, { version: 4 })),
    );
    const second = { ...pending, stored: false };
    await expect(
      runWithContext({ requestId: 'r2', idempotency: second }, () =>
        inOrgTx(t.stores.db, o.orgId, (tx) => recordResponse(tx, o.orgId, { version: 5 })),
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const row = await t.admin('idempotency_keys').where({ organization_id: o.orgId, key }).first();
    expect(row.response_body).toEqual({ version: 3 });
  });

  it('a replayed body without a version sends no ETag', async () => {
    const key = `key-${unique()}`;
    await t.admin('idempotency_keys').insert({
      organization_id: o.orgId,
      key,
      request_hash: requestHash('POST', '/api/v1/loan-applications', body(), o.session.user.id),
      response_status: 201,
      response_body: JSON.stringify(['no-version']),
      expires_at: new Date(Date.now() + 3600e3),
    });
    const res = await create(key, body());
    expect([res.status, res.headers.etag, res.body.data]).toEqual([201, undefined, ['no-version']]);
  });
});

describe('Redis answers later than a request waits for the lock', () => {
  it('the refused request gives the lock back, so its retry is not told that one is still running', async () => {
    const { redis } = t.stores;
    const set = redis.set.bind(redis);
    const late = vi.spyOn(redis, 'set').mockImplementationOnce(async (...args) => {
      const answer = await set(...args); // carried out at once; only the answer is late
      await new Promise((r) => setTimeout(r, 400));
      return answer;
    });
    const key = `late-${unique()}`;
    try {
      expect((await create(key, body())).status).toBe(503);
      expect((await create(key, body())).status).toBe(201);
    } finally {
      late.mockRestore();
    }
  });
});
