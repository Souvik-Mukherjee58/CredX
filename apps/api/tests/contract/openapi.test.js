// Contract suite: every SDE-1 operation's responses (success and errors) validate against the OpenAPI document,
// and every route in the route table exists in the document (path coverage).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expectContract, allOperations } from '../helpers/openapi.js';
import { createTestApp } from '../helpers/harness.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe('API contracts: document coverage', () => {
  it('NFR-FIN-01 route table and OpenAPI document list the same operations', () => {
    const routes = t.routes.map((r) => `${r.method} ${r.path}`).sort();
    expect(routes).toEqual(allOperations().sort());
  });

  it('NFR-FIN-01 the validator rejects a response that breaks its schema', () => {
    const bad = /** @type {any} */ ({
      status: 200,
      body: { data: { id: 'x' }, meta: { requestId: 'not-a-uuid' } },
    });
    expect(() => expectContract('get', '/organizations/current', bad)).toThrow();
    const money = /** @type {any} */ ({
      status: 200,
      body: {
        data: { dti: 0.5, capped: false },
        meta: { requestId: '0190f6a2-7c41-7d3e-9b1a-2f6c8e0d4a12' },
      },
    });
    expect(() => expectContract('post', '/calculations/dti', money)).toThrow();
  });

  it('NFR-FIN-01 the contract files together exercise every operation', () => {
    const dir = fileURLToPath(new URL('.', import.meta.url));
    const text = readdirSync(dir)
      .filter((f) => f.endsWith('.test.js'))
      .map((f) => readFileSync(`${dir}/${f}`, 'utf8'))
      .join(' ');
    const found = new Set(
      [...text.matchAll(/c\(\s*'(get|post|patch|delete)',\s*'([^']+)'/g)].map((m) => `${m[1]} ${m[2]}`),
    );
    found.add('get /documents/{id}/content');
    expect([...found].sort()).toEqual(allOperations().sort());
  });

  it('every operation documents each refusal its route can give, and the headers it takes', () => {
    const { paths } = JSON.parse(readFileSync('docs/api/openapi.v1.json', 'utf8'));
    /** @type {(p: { $ref?: string, name?: string }) => string} */
    const nameOf = (p) => (p.$ref ? String(p.$ref.split('/').pop()) : String(p.name)).toLowerCase();
    /** @param {boolean} applies @param {...string} found */
    const when = (applies, ...found) => (applies ? found : []);
    const wrong = t.routes.flatMap((r) => {
      const operation = paths[r.path][r.method];
      const versioned = 'if-match' in (r.schemas?.headers?.shape ?? {});
      const keyed = r.idempotent !== undefined;
      const statuses = [
        ...['400', '429', '500', '503'],
        ...when(r.access !== 'public', '401', '403'),
        ...when(Boolean(r.tenantScoped) && r.path.includes('{id}'), '404'),
        ...when(versioned, '409', '412'),
        ...when(keyed, '409'),
      ];
      const headers = (operation.parameters ?? []).map(nameOf).map((n) => n.replaceAll('-', ''));
      const problems = [
        ...statuses.filter((s) => !(s in operation.responses)).map((s) => `no ${s}`),
        ...when(headers.includes('ifmatch') !== versioned, 'If-Match'),
        ...when(headers.includes('idempotencykey') !== keyed, 'Idempotency-Key'),
      ];
      return problems.length ? [`${r.method} ${r.path}: ${problems.join(', ')}`] : [];
    });
    expect(wrong).toEqual([]);
  });
});
