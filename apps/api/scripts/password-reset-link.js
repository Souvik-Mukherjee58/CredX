// Creates a single-use link with which ONE user sets a new password (FR-IAM-10). Check first who is asking: the runbook
// "A user forgot the password" says how. The link is printed once and stored nowhere; it works for 30 minutes and
// replaces an earlier unused one. The operator's name and the reason are kept in the audit trail. Usage:
//   MIGRATION_DATABASE_URL=... WEB_BASE_URL=... node scripts/password-reset-link.js \
//     --email <user's email> --operator <your name> --reason <ticket or reason>
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AppError } from '@credx/contracts/errors';
import { schemas } from '@credx/contracts';
import { createDb } from '../src/platform/db.js';
import { createResetToken } from '../src/modules/identity/password-reset.service.js';

const USAGE =
  'usage: MIGRATION_DATABASE_URL=... WEB_BASE_URL=... node scripts/password-reset-link.js --email <email> --operator <your name> --reason <why>';

export class RefusedError extends Error {}

/** @param {string[]} args @param {Record<string, string | undefined>} env */
export function readRequest(args, env) {
  const text = { type: /** @type {const} */ ('string') };
  let values;
  try {
    values = parseArgs({ args, options: { email: text, operator: text, reason: text } }).values;
  } catch {
    throw new RefusedError(USAGE);
  }
  const url = env.MIGRATION_DATABASE_URL;
  const webBaseUrl = env.WEB_BASE_URL;
  const { email, operator, reason } = values;
  if (!url || !webBaseUrl || !email || !operator?.trim() || !reason?.trim()) throw new RefusedError(USAGE);
  if (!schemas.Email.safeParse(email).success) throw new RefusedError('--email is not an email address');
  return { url, webBaseUrl, request: { email, operator: operator.trim(), reason: reason.trim() } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { url, webBaseUrl, request } = readRequest(process.argv.slice(2), process.env);
    const db = createDb(url, 1);
    try {
      const { token, userId, expiresAt } = await createResetToken(
        { db, clock: { now: () => new Date() } },
        request,
      );
      process.stdout.write(
        `Link for user ${userId}, works once, until ${expiresAt.toISOString()}. It is not shown again:\n` +
          `${webBaseUrl}/password-reset#token=${token}\n`,
      );
    } finally {
      await db.destroy();
    }
  } catch (err) {
    const known = err instanceof RefusedError || err instanceof AppError;
    process.stderr.write(
      `no link was created: ${known ? err.message : 'the database refused or cannot be reached'}\n`,
    );
    if (!known && err instanceof Error && 'code' in err) process.stderr.write(`code ${String(err.code)}\n`);
    process.exitCode = known ? 2 : 1;
  }
}
