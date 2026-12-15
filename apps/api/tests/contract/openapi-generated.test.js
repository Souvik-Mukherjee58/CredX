// OpenAPI generated from Zod (quality run 2.13): the document's request schemas are exactly what the generator
// produces from packages/contracts (staleness test), and every route validates its body with the very Zod schema
// its documented component is generated from.
import fs from 'node:fs';
import { schemas } from '@credx/contracts';
import { createTestApp } from '../helpers/harness.js';
import { DOC, regenerate, requestComponents } from '../../../../scripts/openapi/generate.js';

/** @type {Awaited<ReturnType<typeof createTestApp>>} */
let t;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

const doc = JSON.parse(fs.readFileSync(DOC, 'utf8'));

/** The $ref of an operation's JSON request body, if any. @param {any} op @returns {string | undefined} */
const jsonBodyRef = (op) => op?.requestBody?.content?.['application/json']?.schema?.$ref;

describe('NFR-FIN-01 OpenAPI generated from the Zod schemas', () => {
  it('is not stale: regenerating changes nothing', () => {
    const { doc: next, missing } = regenerate(doc);
    expect(next).toEqual(doc);
    expect(missing).toEqual([]);
  });

  it('each JSON request body route uses the Zod schema its documented component is generated from', () => {
    const exported = /** @type {Record<string, unknown>} */ (schemas);
    const mismatches = [];
    for (const r of t.routes) {
      const ref = jsonBodyRef(doc.paths[r.path]?.[r.method]);
      if (!ref) continue;
      const name = ref.split('/').pop();
      if (r.schemas?.body !== exported[name]) mismatches.push(`${r.method} ${r.path} -> ${name}`);
    }
    expect(mismatches).toEqual([]);
    expect(requestComponents(doc).length).toBeGreaterThanOrEqual(17);
  });
});
