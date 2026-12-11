// Declarative route table. Every route states its access ('public', 'session' or a catalogue permission), so the
// route-table test and the tenant-isolation suite can read it, and no route can skip authorize() by accident.
import express from 'express';
import { AppError } from '@credx/contracts/errors';
import { PERMISSIONS } from '@credx/contracts/permissions';
import { rateLimit, validate, reqId } from './middleware.js';
import { extendContext } from '../platform/context.js';

/**
 * @typedef {{
 *   method: 'get' | 'post' | 'patch' | 'delete',
 *   path: string,
 *   access: string,
 *   limit?: 'auth' | 'upload',
 *   schemas?: { body?: import('zod').ZodType, query?: import('zod').ZodType, params?: import('zod').ZodType },
 *   tenantScoped?: boolean,
 *   handler: (req: any, res: import('express').Response) => Promise<void> | void,
 * }} RouteDef
 */
/** @typedef {{ userId: string, orgId: string, roleVersion: number, jti: string, role?: string, permissions?: string[] }} Auth */

/** @param {import('express').Request} req */
function bearer(req) {
  const h = req.get('authorization') ?? '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

/**
 * @param {{ verifyAccess: (t: string) => Omit<Auth, 'role' | 'permissions'>,
 *   loadAccess: (auth: Auth) => Promise<{ role: string, permissions: string[] }> }} auth
 */
function authenticate(auth) {
  /** @param {any} req @param {import('express').Response} _res @param {import('express').NextFunction} next */
  return (req, _res, next) => {
    const token = bearer(req);
    if (!token) throw new AppError('UNAUTHENTICATED', 'Authentication required.');
    req.auth = auth.verifyAccess(token);
    next();
  };
}

/** Step 7: membership active, organization not suspended, rv current; opens the tenant context. */
function tenantContext(/** @type {Parameters<typeof authenticate>[0]} */ auth) {
  /** @param {any} req @param {import('express').Response} _res @param {import('express').NextFunction} next */
  return async (req, _res, next) => {
    const access = await auth.loadAccess(req.auth);
    req.auth = { ...req.auth, ...access };
    extendContext({ orgId: req.auth.orgId, userId: req.auth.userId });
    next();
  };
}

/** Step 8. @param {string} permission */
export function authorize(permission) {
  if (!PERMISSIONS.includes(permission)) throw new Error(`Unknown permission ${permission}`);
  /** @param {any} req @param {import('express').Response} _res @param {import('express').NextFunction} next */
  const mw = (req, _res, next) => {
    if (!req.auth?.permissions?.includes(permission))
      throw new AppError('FORBIDDEN', 'You do not have permission for this action.');
    next();
  };
  mw.permission = permission;
  return mw;
}

/**
 * @param {RouteDef[]} routes
 * @param {{ redis: import('ioredis').Redis, config: import('../config/index.js').Config, auth: Parameters<typeof authenticate>[0], clock: { now: () => Date } }} deps
 */
export function buildRouter(routes, { redis, config, auth, clock }) {
  const router = express.Router();
  const ipLimit = rateLimit({
    redis,
    group: 'auth',
    now: clock.now,
    limit: config.AUTH_RATE_LIMIT_PER_MINUTE,
    key: (r) => r.ip ?? 'unknown',
  });
  const userLimit = rateLimit({
    redis,
    group: 'user',
    now: clock.now,
    limit: config.USER_RATE_LIMIT_PER_MINUTE,
    key: (r) => /** @type {any} */ (r).auth.userId,
  });
  const uploadLimit = rateLimit({
    redis,
    group: 'upload',
    now: clock.now,
    limit: config.UPLOAD_RATE_LIMIT_PER_MINUTE,
    key: (r) => /** @type {any} */ (r).auth.userId,
  });
  for (const route of routes) {
    /** @type {any[]} */
    const chain = [];
    if (route.access === 'public') chain.push(ipLimit);
    else
      chain.push(authenticate(auth), route.limit === 'upload' ? uploadLimit : userLimit, tenantContext(auth));
    if (route.access !== 'public' && route.access !== 'session') chain.push(authorize(route.access));
    if (route.schemas) chain.push(validate(route.schemas));
    router[route.method](route.path.replace(/\{(\w+)\}/g, ':$1'), ...chain, route.handler);
  }
  return router;
}

/** @param {import('express').Response} res @param {number} status @param {unknown} data @param {number} [version] */
export function sendData(res, status, data, version) {
  if (version !== undefined) res.setHeader('ETag', `"${version}"`);
  res.status(status).json({ data, meta: { requestId: reqId() } });
}

/** @param {import('express').Response} res @param {unknown[]} data @param {string | null} nextCursor @param {number} limit */
export function sendList(res, data, nextCursor, limit) {
  res.status(200).json({ data, meta: { requestId: reqId(), nextCursor, limit } });
}

/** Reads If-Match as an integer version: missing -> 412, malformed -> 409 VERSION_MISMATCH. @param {import('express').Request} req */
export function ifMatch(req) {
  const raw = req.get('if-match');
  if (!raw) throw new AppError('PRECONDITION_FAILED', 'If-Match header is required.');
  const m = /^(?:W\/)?"?(\d+)"?$/.exec(raw.trim());
  if (!m) throw new AppError('VERSION_MISMATCH', 'If-Match does not match the current version.');
  return Number(m[1]);
}

/** Optimistic lock check (FR-APP-04). @param {number} current @param {number} expected */
export function assertVersion(current, expected) {
  if (current !== expected)
    throw new AppError('VERSION_MISMATCH', 'The resource was changed by someone else; reload and retry.');
}
