// Hard rule 8 / NFR-SEC-11 at every log call site: each `logger.<level>(...)` in apps/api/src logs
// only allow-listed fields and a fixed message. A new field must be added here on purpose, after checking it can never
// carry a secret, token, PAN, phone number, name or date of birth. The runtime check (no PII in the logs of a full
// journey) is tests/security/hardening.test.js; this one makes a new log line visible in review.
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(import.meta.dirname, '..', '..', 'src');
/** Fields a log line may carry, and why each is safe. */
const ALLOWED = {
  method: 'HTTP method',
  url: 'path with the query string removed on /auth and /borrowers (sanitizeUrl)',
  status: 'HTTP status code',
  durationMs: 'number',
  code: 'error code from the closed ErrorCode list',
  err: 'error name and code; for an unhandled error also its message and stack, which a driver could fill with a value the client sent (open: inputs are validated before the database)',
  group: 'rate-limit group name',
  active: 'model version',
  shadow: 'model version',
  port: 'number',
  published: 'count',
  stream: 'Redis stream name, built from a fixed prefix and topic',
  entryId: 'Redis stream entry id: a timestamp and a sequence number',
  eventType: 'domain event type, such as loan_application.submitted: a fixed name, never data',
  reason:
    'dead-letter reason: one of the fixed strings in stream-consumer.js or PoisonMessageError messages written in code',
  done: 'count',
  dead: 'count',
  retry: 'count',
  requeued: 'count',
  outboxDeleted: 'count',
  idempotencyDeleted: 'count',
  streamEntriesTrimmed: 'count',
  orphansDeleted: 'count',
  store: 'postgres, mongo or redis',
  metric: 'name of a metric, fixed in the code',
  suppressed: 'count of like messages held back',
};
const CALL = /\blogger\??\.(trace|debug|info|warn|error|fatal)\(/g;

/** @param {string} dir @returns {string[]} */
const files = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return files(full);
    return e.name.endsWith('.js') ? [full] : [];
  });

/** The argument text of the call starting at `open` (index of its opening parenthesis). @param {string} text @param {number} open */
function argsOf(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    if (text[i] === ')') depth -= 1;
    if (depth === 0) return text.slice(open + 1, i);
  }
  throw new Error('unbalanced call');
}

/** Top-level keys of an object literal's text (`{ a: 1, b }`), ignoring nested braces. @param {string} obj */
function topKeys(obj) {
  let depth = 0;
  let current = '';
  /** @type {string[]} */
  const parts = [];
  for (const ch of obj.slice(1, obj.lastIndexOf('}'))) {
    if ('{(['.includes(ch)) depth += 1;
    if ('})]'.includes(ch)) depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  parts.push(current);
  return parts.map((p) => p.trim().split(':')[0].trim()).filter(Boolean);
}

const sites = files(SRC).flatMap((file) => {
  const text = fs.readFileSync(file, 'utf8');
  return [...text.matchAll(CALL)].map((m) => ({
    where: `${path.relative(SRC, file)}:${text.slice(0, m.index).split('\n').length}`,
    args: argsOf(text, (m.index ?? 0) + m[0].length - 1).trim(),
  }));
});

describe('NFR-SEC-11 log call sites', () => {
  it('finds the known log sites (the scan works)', () => {
    expect(sites.length).toBeGreaterThanOrEqual(13);
  });

  it('every log site uses only allow-listed fields and a fixed message', () => {
    /** @type {string[]} */
    const problems = [];
    for (const s of sites) {
      const obj = s.args.startsWith('{') ? s.args.slice(0, s.args.lastIndexOf('}') + 1) : '';
      for (const key of obj ? topKeys(obj) : [])
        if (!(key in ALLOWED)) problems.push(`${s.where} field ${key}`);
      const message = (obj ? s.args.slice(obj.length).replace(/^\s*,/, '') : s.args).trim().replace(/,$/, '');
      if (!/^'[^'$`]*'$/.test(message)) problems.push(`${s.where} message ${message}`);
    }
    expect(problems).toEqual([]);
  });

  it('the checker itself flags a disallowed field and a built message', () => {
    expect(topKeys('{ method: m, pan: x, err: { name: e.name } }')).toEqual(['method', 'pan', 'err']);
    expect(/^'[^'$`]*'$/.test('`user ${name}`')).toBe(false);
  });
});
