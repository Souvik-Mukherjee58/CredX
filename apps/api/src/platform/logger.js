// Structured logging with redaction (NFR-SEC-11, NFR-OBS-01). Bodies are never logged; the redact paths are the
// list in docs/security/privacy-and-consent.md. Every line carries requestId and orgId from the context.
import pino from 'pino';
import { currentContext } from './context.js';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf"]',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.newPassword',
  'req.body.owner.password',
  'req.body.token',
  'req.body.mfaToken',
  'req.body.code',
  'req.body.recoveryCode',
  'req.body.pan',
  'req.body.phone',
  'req.body.accountNumber',
  'req.body.fullName',
  'req.body.dateOfBirth',
  'req.body.owner.fullName',
  '*.password',
  '*.passwordHash',
  '*.pan',
  '*.phone',
  '*.accountNumber',
  '*.fullName',
  '*.dateOfBirth',
  '*.accessToken',
  '*.refreshToken',
  '*.token',
  '*.secret',
  '*.totpSecret',
  '*.dek',
  'err.response.data',
];

/**
 * @param {{ level: string, destination?: import('pino').DestinationStream }} opts
 * @returns {import('pino').Logger}
 */
export function createLogger({ level, destination }) {
  const options = {
    level,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    base: { service: 'credx-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    mixin() {
      const ctx = currentContext();
      return ctx ? { requestId: ctx.requestId, orgId: ctx.orgId } : {};
    },
  };
  return destination ? pino(options, destination) : pino(options);
}

/**
 * Removes query strings on /auth and /borrowers routes (second line of defence), and every cursor: that of a list in
 * name order holds a person's name. @param {string} url
 */
export function sanitizeUrl(url) {
  const [path] = url.split('?');
  if (/\/(auth|borrowers)(\/|$)/.test(path)) return path;
  return url.replace(/([?&]cursor=)[^&]*/gi, '$1removed');
}

/** What a log line may say about an error: its type and code, never its message. @param {unknown} err */
export const errorFields = (err) => ({
  name: err instanceof Error ? err.name : 'unknown',
  ...(err instanceof Error && 'code' in err && typeof err.code === 'string' ? { code: err.code } : {}),
});

/**
 * Lets one report through every `everyMs`, with the number held back since the last one: a store that is down fails
 * many times a second.
 * @param {number} [everyMs]
 */
export function quietly(everyMs = 30_000) {
  let next = 0;
  let suppressed = 0;
  /** @param {(suppressed: number) => void} write */
  return (write) => {
    if (Date.now() < next) {
      suppressed += 1;
      return;
    }
    write(suppressed);
    suppressed = 0;
    next = Date.now() + everyMs;
  };
}
