// Declarative route table. Every route states its access ('public', 'session' or a catalogue permission), so the
// route-table test and the tenant-isolation suite can read it, and no route can skip authorize() by accident.
import express from 'express';
import { z } from 'zod';
import { AppError } from '@credx/contracts/errors';
import { PERMISSIONS } from '@credx/contracts/permissions';
import { validate } from './middleware.js';
import { rateLimit } from './rate-limit.js';
import { idempotency } from './idempotency.js';
import { labelRoute } from '../platform/metrics.js';
import { stateOf, claimsOf, authOf, validOf } from './request-state.js';
import { extendContext } from '../platform/context.js';

/** @typedef {import('./types.js').RouteSchemas} RouteSchemas */
/** @typedef {import('./types.js').RouteDef} RouteDef */
/** @typedef {import('./types.js').TokenClaims} TokenClaims */
/** @typedef {import('./types.js').AuthContext} AuthContext */
/** @typedef {import('express').RequestHandler} RequestHandler */
/**
 * @typedef {{ verifyAccess: (token: string) => TokenClaims,
 *   loadAccess: (claims: TokenClaims) => Promise<{ role: string, permissions: string[] }> }} AuthPort
 */

/**
 * Declares a secured route; the handler's req.valid is typed from the route's schemas.
 * @template {RouteSchemas} S
 * @param {import('./types.js').SecuredSpec<S>} spec
 * @returns {import('./types.js').SecuredRoute}
 */
export function route(spec) {
  return { ...spec, kind: 'secured' };
}

/**
 * Declares a public route (IP rate limit, no authentication).
 * @template {RouteSchemas} S
 * @param {import('./types.js').PublicSpec<S>} spec
 * @returns {import('./types.js').PublicRoute}
 */
export function publicRoute(spec) {
  return { ...spec, kind: 'public', access: 'public' };
}

/** @param {import('express').Request} req */
function bearer(req) {
  const h = req.get('authorization') ?? '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

/** Step 5: a valid access token. @param {AuthPort} auth @returns {RequestHandler} */
function authenticate(auth) {
  return (req, _res, next) => {
    const token = bearer(req);
    if (!token) throw new AppError('UNAUTHENTICATED', 'Authentication required.');
    stateOf(req).claims = auth.verifyAccess(token);
    next();
  };
}

/** Step 7: session alive (its membership and organization active too), rv current; opens the tenant context. @param {AuthPort} auth @returns {RequestHandler} */
function tenantContext(auth) {
  return async (req, _res, next) => {
    const claims = claimsOf(req);
    const access = await auth.loadAccess(claims);
    stateOf(req).auth = { ...claims, ...access };
    extendContext({ orgId: claims.orgId, userId: claims.userId, familyId: claims.sessionId });
    next();
  };
}

/** Step 8. @param {string} permission @returns {RequestHandler & { permission: string }} */
export function authorize(permission) {
  if (!PERMISSIONS.includes(permission)) throw new Error(`Unknown permission ${permission}`);
  /** @type {(req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => void} */
  const mw = (req, _res, next) => {
    if (!authOf(req).permissions.includes(permission))
      throw new AppError('FORBIDDEN', 'You do not have permission for this action.');
    next();
  };
  return Object.assign(mw, { permission });
}

/** @param {RouteDef} r @returns {RequestHandler} */
function terminal(r) {
  if (r.kind === 'public') return (req, res) => r.handler(Object.assign(req, { valid: validOf(req) }), res);
  return async (req, res) => {
    try {
      await r.handler(Object.assign(req, { valid: validOf(req), auth: authOf(req) }), res);
    } finally {
      stateOf(req).onHandled?.();
    }
  };
}

/**
 * @typedef {{ db: import('knex').Knex, redis: import('ioredis').Redis, config: import('../config/index.js').Config, auth: AuthPort,
 *   clock: { now: () => Date }, logger: import('pino').Logger }} RouterDeps
 */

/** @param {RouterDeps} deps */
function limiters({ redis, config, clock, logger }) {
  /** @param {import('express').Request} r */
  const byUser = (r) => claimsOf(r).userId;
  return {
    // Login, registration and invitation acceptance: strict, per IP, fail closed (credential guessing).
    ip: rateLimit({
      redis,
      group: 'auth',
      now: clock.now,
      logger,
      failClosed: true,
      limit: config.AUTH_RATE_LIMIT_PER_MINUTE,
      key: (r) => r.ip ?? 'unknown',
    }),
    // Refresh presents a 256-bit secret, not a guessable credential: its own per-IP budget, so a busy office behind one
    // IP never spends the login budget by refreshing; fail closed like the other public routes (ADR-0021).
    refresh: rateLimit({
      redis,
      group: 'refresh',
      now: clock.now,
      logger,
      failClosed: true,
      limit: config.REFRESH_RATE_LIMIT_PER_MINUTE,
      key: (r) => r.ip ?? 'unknown',
    }),
    user: rateLimit({
      redis,
      group: 'user',
      now: clock.now,
      logger,
      limit: config.USER_RATE_LIMIT_PER_MINUTE,
      key: byUser,
    }),
    // A password check by a signed-in user: as strict as login, whoever holds the token (credential guessing).
    credentials: rateLimit({
      redis,
      group: 'credentials',
      now: clock.now,
      logger,
      failClosed: true,
      limit: config.AUTH_RATE_LIMIT_PER_MINUTE,
      key: byUser,
    }),
    upload: rateLimit({
      redis,
      group: 'upload',
      now: clock.now,
      logger,
      limit: config.UPLOAD_RATE_LIMIT_PER_MINUTE,
      key: byUser,
    }),
  };
}

/** A route that declares no query (or, for writes, no body) accepts none: unknown input is 400. */
const NOTHING = z.strictObject({});

/** @param {RouteDef} r @returns {RouteSchemas} */
function strictSchemas(r) {
  const write = r.method !== 'get';
  return { query: NOTHING, ...(write ? { body: NOTHING } : {}), ...r.schemas };
}

/** @param {RouteDef[]} routes @param {RouterDeps} deps */
export function buildRouter(routes, deps) {
  const router = express.Router();
  const limit = limiters(deps);
  /** @param {RouteDef} r */
  const securedLimit = (r) =>
    r.limit === 'upload' || r.limit === 'credentials' ? limit[r.limit] : limit.user;
  for (const r of routes) {
    /** @type {RequestHandler[]} */
    const chain = [labelRoute(`/api/v1${r.path.replace(/\{(\w+)\}/g, ':$1')}`)];
    if (r.kind === 'public') chain.push(r.limit === 'refresh' ? limit.refresh : limit.ip);
    else chain.push(authenticate(deps.auth), securedLimit(r), tenantContext(deps.auth));
    if (r.kind === 'secured' && r.access !== 'session') chain.push(authorize(r.access));
    chain.push(validate(strictSchemas(r)));
    if (r.kind === 'secured' && r.idempotent !== undefined)
      chain.push(idempotency({ db: deps.db, redis: deps.redis, status: r.idempotent, now: deps.clock.now }));
    router[r.method](r.path.replace(/\{(\w+)\}/g, ':$1'), ...chain, terminal(r));
  }
  return router;
}
