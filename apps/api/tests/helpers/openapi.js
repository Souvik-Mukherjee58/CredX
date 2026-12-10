// Validates API responses against docs/api/openapi.v1.json with ajv (OD-17 item 3, 13 Testing strategy "Contract").
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

const doc = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../docs/api/openapi.v1.json', import.meta.url)), 'utf8'),
);
const ajv = new Ajv({ strict: false, allErrors: true });
ajv.addFormat('uuid', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
ajv.addFormat(
  'date-time',
  (v) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v) && !Number.isNaN(Date.parse(v)),
);
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
ajv.addFormat('email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/);
ajv.addSchema(doc, 'openapi');

/** @param {string} s */
const pointer = (s) => s.replace(/~/g, '~0').replace(/\//g, '~1');

/** @type {Set<string>} */
export const covered = new Set();

/**
 * Asserts that a response matches its operation's declared schema for that status.
 * @param {string} method lower-case
 * @param {string} path OpenAPI path such as /borrowers/{id}
 * @param {import('supertest').Response} res
 */
export function expectContract(method, path, res) {
  const op = doc.paths[path]?.[method];
  if (!op) throw new Error(`No OpenAPI operation for ${method} ${path}`);
  let response = op.responses[String(res.status)];
  if (!response) throw new Error(`${method} ${path} has no declared ${res.status} response`);
  covered.add(`${method} ${path}`);
  let ref = `openapi#/paths/${pointer(path)}/${method}/responses/${res.status}`;
  if (response.$ref) {
    ref = `openapi${response.$ref}`;
    response = doc.components.responses[response.$ref.split('/').pop()];
  }
  const json = response.content?.['application/json'];
  if (!json) {
    expect(res.text ?? '').toBe('');
    return;
  }
  const validate = ajv.getSchema(`${ref}/content/application~1json/schema`);
  if (!validate) throw new Error(`Schema not found for ${ref}`);
  const ok = validate(res.body);
  expect({ op: `${method} ${path} ${res.status}`, errors: ok ? null : validate.errors }).toEqual({
    op: `${method} ${path} ${res.status}`,
    errors: null,
  });
}

/** Every SDE-1 operation in the document. */
export function allOperations() {
  return Object.entries(doc.paths).flatMap(([p, ops]) =>
    Object.keys(/** @type {object} */ (ops))
      .filter((m) => ['get', 'post', 'patch', 'delete'].includes(m))
      .map((m) => `${m} ${p}`),
  );
}
