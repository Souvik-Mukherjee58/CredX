// Writes infra/compose/.env from .env.example with freshly generated local keys. Never overwrites an existing file.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = 'infra/compose/.env';
if (existsSync(target)) {
  console.log(`${target} already exists; leaving it unchanged.`);
  process.exit(0);
}
const key = () => randomBytes(32).toString('base64');
const text = readFileSync('.env.example', 'utf8')
  .replace('<at-least-32-random-bytes-base64>', key())
  .replace('<32-random-bytes-base64>', key())
  .replace('<32-random-bytes-base64-different-from-the-master-key>', key());
writeFileSync(target, text, { mode: 0o600 });
console.log(`Wrote ${target} with new local keys.`);
