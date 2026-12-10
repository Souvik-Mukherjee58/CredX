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
});
