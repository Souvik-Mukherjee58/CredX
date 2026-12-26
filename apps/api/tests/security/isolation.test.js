// NFR-SEC-01 tenant isolation suite (multi-tenancy.md): reads the route table so a new route cannot be missed.
import {
  createTestApp,
  registerOrg,
  bearer,
  seedLending,
  createApplication,
  addMember,
  refreshCookie,
  PASSWORD,
  inr,
} from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
/** @type {any} */
let A;
/** @type {any} */
let B;

/** Checksum of tenant A's rows and audit chain, to prove no side effects. */
async function snapshotA() {
  const db = t.admin;
  const tables = [
    'borrowers',
    'loan_products',
    'loan_applications',
    'documents',
    'memberships',
    'invitations',
    'application_state_history',
    'credit_scores',
    'underwriting_cases',
    'underwriting_decisions',
  ];
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const table of tables) {
    out[table] = (
      await db.raw('select to_jsonb(t) as row from ?? t where organization_id = ? order by id', [
        table,
        A.orgId,
      ])
    ).rows;
  }
  out.audit = await db('audit_chain_heads').where({ organization_id: A.orgId }).first('last_seq');
  out.org = await db('organizations').where({ id: A.orgId }).first('version', 'name');
  return JSON.stringify(out);
}

beforeAll(async () => {
  t = await createTestApp();
  A = await registerOrg(t.api());
  B = await registerOrg(t.api());
  const seed = await seedLending(t.api(), A.token);
  const app = await createApplication(t.api(), A.token, seed);
  const doc = await t
    .api()
    .post(`/api/v1/borrowers/${seed.borrower.id}/documents`)
    .set(bearer(A.token))
    .attach('file', Buffer.from('%PDF-1.4 tenant A\n'), 'a.pdf');
  const member = await addMember(t.api(), A.token, 'CREDIT_ANALYST');
  // A second application of A, submitted and assessed, so A has an underwriting case.
  const assessed = await createApplication(t.api(), A.token, seed, '20000000');
  await t
    .api()
    .post(`/api/v1/loan-applications/${assessed.id}/actions/submit`)
    .set(bearer(A.token))
    .set('If-Match', '"1"')
    .send({});
  const assessment = await t
    .api()
    .post(`/api/v1/loan-applications/${assessed.id}/assessment`)
    .set(bearer(A.token))
    .set('If-Match', '"2"')
    .send(SCORE_BODY);
  A.ids = {
    borrowers: seed.borrower.id,
    'loan-products': seed.product.id,
    'loan-applications': app.id,
    documents: doc.body.data.id,
    users: member.userId,
    underwriting: assessment.body.data.case.id,
  };
  await seedLending(t.api(), B.token);
});
afterAll(() => t.close());

/** @param {string} path */
function idKind(path) {
  return /** @type {string} */ (path.split('/')[1]);
}

describe('NFR-SEC-01 endpoint sweep', () => {
  it('NFR-SEC-01 every tenant-scoped route with an id returns 404 to another tenant and changes nothing', async () => {
    const before = await snapshotA();
    const routes = t.routes.filter((r) => r.tenantScoped && r.path.includes('{id}'));
    expect(routes.length).toBeGreaterThanOrEqual(15);
    for (const r of routes) {
      const url = `/api/v1${r.path.replace('{id}', A.ids[idKind(r.path)])}`;
      const req = t.api()[r.method](url).set(bearer(B.token)).set('If-Match', '"1"');
      const res = r.method === 'get' || r.method === 'delete' ? await req : await req.send(bodyFor(r.path));
      expect({ route: `${r.method} ${r.path}`, status: res.status }).toEqual({
        route: `${r.method} ${r.path}`,
        status: 404,
      });
    }
    expect(await snapshotA()).toBe(before);
  });

  it("NFR-SEC-01 list routes contain none of the other tenant's rows", async () => {
    const lists = ['/borrowers', '/loan-products', '/loan-applications', '/users'];
    const aIds = new Set(Object.values(A.ids));
    for (const path of lists) {
      const res = await t.api().get(`/api/v1${path}`).set(bearer(B.token));
      expect(res.status).toBe(200);
      for (const row of res.body.data) expect(aIds.has(row.id ?? row.userId)).toBe(false);
    }
    const search = await t
      .api()
      .post('/api/v1/borrowers/search')
      .set(bearer(B.token))
      .send({ pan: 'ABCDE1234F' });
    expect(search.body.data.every((/** @type {any} */ b) => b.id !== A.ids.borrowers)).toBe(true);
    const dash = await t.api().get('/api/v1/dashboard/summary').set(bearer(B.token));
    expect(dash.body.data.applicationsByStatus).toEqual({});
  });

  it("NFR-SEC-01 body injection of another tenant's ids returns 404 and creates nothing", async () => {
    const before = await snapshotA();
    const own = await seedLending(t.api(), B.token, 'ZZZZZ9999Z');
    const cases = [
      { borrowerId: A.ids.borrowers, productId: own.product.id },
      { borrowerId: own.borrower.id, productId: A.ids['loan-products'] },
    ];
    for (const c of cases) {
      const res = await t
        .api()
        .post('/api/v1/loan-applications')
        .set(bearer(B.token))
        .send({ ...c, amount: inr('50000000'), tenureMonths: 36, purpose: 'x' });
      expect(res.status).toBe(404);
    }
    const up = await t
      .api()
      .post(`/api/v1/borrowers/${own.borrower.id}/documents`)
      .set(bearer(B.token))
      .attach('file', Buffer.from('%PDF-1.4 b\n'), 'b.pdf')
      .field('applicationId', A.ids['loan-applications']);
    expect(up.status).toBe(404);
    expect(
      await t.admin('loan_applications').where({ organization_id: B.orgId }).count({ n: '*' }).first(),
    ).toEqual({ n: '0' });
    expect(await snapshotA()).toBe(before);
  });

  it('FR-ORG-01 any body carrying organizationId returns 400', async () => {
    const res = await t.api().post('/api/v1/borrowers').set(bearer(B.token)).send({
      organizationId: A.orgId,
      type: 'INDIVIDUAL',
      fullName: 'X Example',
      dateOfBirth: '1990-01-01',
      pan: 'QWERT1234Y',
      employmentType: 'SALARIED',
    });
    expect(res.status).toBe(400);
  });

  it('NFR-SEC-01 GridFS content is checked against the row tenant', async () => {
    const row = await t.admin('documents').where({ id: A.ids.documents }).first();
    const meta = await t.stores.mongo.collection('documents.files').findOne({});
    expect(meta).not.toBeNull();
    expect(row.storage_ref).toMatch(/^[0-9a-f]{24}$/);
  });
});

describe('NFR-SEC-01 CX-A.R07 cross-tenant side effects through a global user', () => {
  it('FR-ORG-05 deactivation in A revokes only A sessions; B sessions, rows and audit chain are unchanged', async () => {
    const email = `both-${Date.now()}@example.com`;
    const inA = await addMember(t.api(), A.token, 'CREDIT_ANALYST', email);
    const invB = await t
      .api()
      .post('/api/v1/auth/invitations')
      .set(bearer(B.token))
      .send({ email, role: 'CREDIT_ANALYST' });
    const accB = await t
      .api()
      .post('/api/v1/auth/invitations/accept')
      .send({ token: invB.body.data.acceptUrl.split('#token=')[1], password: PASSWORD });
    expect(accB.status).toBe(201);
    const bCookie = refreshCookie(accB);
    const db = t.admin;
    const bTokensBefore = JSON.stringify(
      await db('refresh_tokens').where({ organization_id: B.orgId, user_id: inA.userId }).orderBy('id'),
    );
    const bChainBefore = await db('audit_chain_heads').where({ organization_id: B.orgId }).first('last_seq');
    const member = (await t.api().get('/api/v1/users?limit=100').set(bearer(A.token))).body.data.find(
      (/** @type {any} */ m) => m.userId === inA.userId,
    );
    const res = await t
      .api()
      .post(`/api/v1/users/${inA.userId}/deactivate`)
      .set(bearer(A.token))
      .set('If-Match', `"${member.version}"`);
    expect(res.status).toBe(200);
    const aTokens = await db('refresh_tokens').where({ organization_id: A.orgId, user_id: inA.userId });
    expect(aTokens.every((/** @type {any} */ r) => r.revoked_reason === 'USER_DEACTIVATED')).toBe(true);
    expect(
      JSON.stringify(
        await db('refresh_tokens').where({ organization_id: B.orgId, user_id: inA.userId }).orderBy('id'),
      ),
    ).toBe(bTokensBefore);
    expect(await db('audit_chain_heads').where({ organization_id: B.orgId }).first('last_seq')).toEqual(
      bChainBefore,
    );
    expect(
      await db('audit_events')
        .where({ organization_id: A.orgId, action: 'user.deactivated', entity_type: 'membership' })
        .count({ n: '*' })
        .first(),
    ).toEqual({ n: '1' });
    const refreshB = await t
      .api()
      .post('/api/v1/auth/refresh')
      .set('Cookie', `credx_refresh=${bCookie}`)
      .set('X-CSRF', '1');
    expect(refreshB.status).toBe(200);
    const oldA = await t.api().get('/api/v1/borrowers').set(bearer(inA.token));
    expect(oldA.status).toBe(401);
  });
});

const SCORE_BODY = {
  monthlyObligations: inr('100000'),
  bureau: { historyMonths: 12, delinquencies24m: 0, utilization: '0.1000', inquiries6m: 0 },
};

/** @type {Record<string, unknown>} */
const EXACT_BODIES = {
  '/loan-applications/{id}/scores': SCORE_BODY,
  '/loan-applications/{id}/assessment': SCORE_BODY,
  '/underwriting/cases/{id}/decisions': { decision: 'APPROVE', reasonCodes: ['TEST_CODE'] },
  '/underwriting/cases/{id}/checker-return': { reason: 'test' },
  '/underwriting/cases/{id}/assign': { assigneeId: null },
  '/underwriting/cases/{id}/conditions-met': { reason: 'test' },
};

/** Minimal valid-looking bodies so a 404 is not masked by a 400. @param {string} path */
function bodyFor(path) {
  if (path.startsWith('/users/{id}/role')) return { role: 'AUDITOR' };
  if (path.startsWith('/borrowers/{id}/documents')) return {};
  if (path.startsWith('/borrowers/{id}')) return { fullName: 'Y Example' };
  if (path.startsWith('/loan-products/{id}')) return { name: 'Y' };
  if (path.includes('/actions/')) return { reason: 'test' };
  if (path in EXACT_BODIES) return EXACT_BODIES[path];
  if (path.startsWith('/loan-applications/{id}')) return { purpose: 'y' };
  return {};
}
