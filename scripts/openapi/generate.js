// Generates the request-body schemas of docs/api/openapi.v1.json from the shared Zod schemas (quality run 2.13).
// Every requestBody $ref that names an export of packages/contracts/src/schemas.js is regenerated with
// z.toJSONSchema (input side, so defaults are optional). The rest of the document stays hand-written.
// Usage: node scripts/openapi/generate.js            check; exit 1 when the document is stale
//        node scripts/openapi/generate.js --write    rewrite the document
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import * as schemas from '../../packages/contracts/src/schemas.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DOC = path.join(root, 'docs/api/openapi.v1.json');

/** Names of the components referenced as JSON request bodies. @param {any} doc */
export function requestComponents(doc) {
  const names = new Set();
  for (const ops of Object.values(doc.paths))
    for (const op of Object.values(ops)) {
      const ref = op.requestBody?.content?.['application/json']?.schema?.$ref;
      if (typeof ref === 'string') names.add(ref.split('/').pop());
    }
  return [...names].sort();
}

/** JSON Schema of one contract schema, as it appears in the document. @param {z.ZodType} schema */
export function generated(schema) {
  const json = { ...z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) };
  delete json.$schema;
  return json;
}

/** The document with every generated component replaced. @param {any} doc */
export function regenerate(doc) {
  const next = structuredClone(doc);
  const missing = [];
  for (const name of requestComponents(doc)) {
    const schema = /** @type {Record<string, unknown>} */ (schemas)[name];
    if (!(schema instanceof z.ZodType)) missing.push(name);
    else next.components.schemas[name] = generated(schema);
  }
  return { doc: next, missing };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const current = JSON.parse(fs.readFileSync(DOC, 'utf8'));
  const { doc, missing } = regenerate(current);
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  if (process.argv.includes('--write')) {
    fs.writeFileSync(DOC, text);
    console.log(`regenerated ${requestComponents(current).length - missing.length} request schemas`);
  } else if (text !== fs.readFileSync(DOC, 'utf8')) {
    console.log('ERROR docs/api/openapi.v1.json is stale: run node scripts/openapi/generate.js --write');
    process.exitCode = 1;
  } else console.log('openapi request schemas are up to date');
  for (const name of missing) console.log(`hand-written (no Zod export): ${name}`);
}
