// Pipeline steps 1, 3, 4, 6, 9 and 12 of 08 API architecture.
import { AppError } from '@credx/contracts/errors';
import { HEADER_ERRORS } from '@credx/contracts/schemas';
import { ZodError } from 'zod';
import { isUuid, uuidv7 } from '../platform/ids.js';
import { runWithContext, currentContext } from '../platform/context.js';
import { sanitizeUrl } from '../platform/logger.js';
import { stateOf } from './request-state.js';

/** @typedef {import('express').Request} Req */
/** @typedef {import('express').Response} Res */
/** @typedef {import('express').NextFunction} Next */

/** Step 1: accept a valid inbound X-Request-Id or generate one, then open the request context. */
export function requestId() {
  /** @param {Req} req @param {Res} res @param {Next} next */
  return (req, res, next) => {
    const inbound = req.get('x-request-id');
    const id = isUuid(inbound) ? inbound : uuidv7();
    res.setHeader('X-Request-Id', id);
    runWithContext({ requestId: id, ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null }, () =>
      next(),
    );
  };
}

/** @returns {string} */
export function reqId() {
  return currentContext()?.requestId ?? uuidv7();
}

/** Step 3: one structured line per request. Bodies are never logged. @param {import('pino').Logger} logger */
export function httpLogger(logger) {
  /** @param {Req} req @param {Res} res @param {Next} next */
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number((process.hrtime.bigint() - start) / 1000n) / 1000;
      logger.info(
        { method: req.method, url: sanitizeUrl(req.originalUrl), status: res.statusCode, durationMs },
        'request',
      );
    });
    next();
  };
}

/**
 * Steps 4 and 6: fixed one-minute window in Redis. Global keys hold no tenant data.
 * @param {{ redis: import('ioredis').Redis, group: string, limit: number, key: (req: Req) => string, now?: () => Date }} opts
 */
export function rateLimit({ redis, group, limit, key, now = () => new Date() }) {
  /** @param {Req} req @param {Res} res @param {Next} next */
  return async (req, res, next) => {
    const windowSec = 60;
    const nowSec = Math.floor(now().getTime() / 1000);
    const window = nowSec - (nowSec % windowSec);
    const redisKey = `rl:${group}:${key(req)}:${window}`;
    const count = await redis.incr(redisKey);
    if (count === 1) await redis.expire(redisKey, windowSec + 1);
    if (count > limit) {
      res.setHeader('Retry-After', String(window + windowSec - nowSec));
      throw new AppError('RATE_LIMITED', 'Too many requests; retry later.');
    }
    next();
  };
}

/** @param {ZodError} err @returns {AppError} a header failure keeps its documented code (HEADER_ERRORS) */
function headerError(err) {
  const issue = err.issues[0];
  const codes = HEADER_ERRORS[String(issue?.path[0])];
  if (!codes) return new AppError('VALIDATION_FAILED', 'Request validation failed.', zodDetails(err));
  const missing = issue?.code === 'invalid_type';
  const code = missing ? codes.missing : codes.invalid;
  return new AppError(
    code,
    missing ? `${String(issue?.path[0])} header is required.` : 'A request header is invalid.',
    zodDetails(err),
  );
}

/**
 * Step 9: strict Zod parse of params, query and body (then headers) into the request state.
 * @param {import('./types.js').RouteSchemas} schemas
 */
export function validate(schemas) {
  /** @param {Req} req @param {Res} _res @param {Next} next */
  return (req, _res, next) => {
    const parse = (/** @type {import('zod').ZodType | undefined} */ schema, /** @type {unknown} */ input) =>
      schema ? schema.parse(input) : undefined;
    /** @type {import('./request-state.js').AnyValid} */
    const valid = {
      params: parse(schemas.params, req.params),
      query: parse(schemas.query, req.query),
      body: parse(schemas.body, req.body ?? {}),
      headers: undefined,
    };
    if (schemas.headers) {
      const result = schemas.headers.safeParse(req.headers);
      if (!result.success) throw headerError(result.error);
      valid.headers = result.data;
    }
    stateOf(req).valid = valid;
    next();
  };
}

/** @param {ZodError} err */
function zodDetails(err) {
  return err.issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message }));
}

/** body-parser marks its errors with a `type` string. @param {unknown} err @returns {string | null} */
function bodyParserType(err) {
  return err instanceof Error && 'type' in err && typeof err.type === 'string' ? err.type : null;
}

/** @param {unknown} err @returns {AppError | null} */
function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError)
    return new AppError('VALIDATION_FAILED', 'Request validation failed.', zodDetails(err));
  const type = bodyParserType(err);
  if (type === 'entity.too.large') return new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large.');
  if (type === 'entity.parse.failed') return new AppError('VALIDATION_FAILED', 'Malformed JSON body.');
  return null;
}

/** Step 12: map errors to the envelope; never leak stack traces, SQL or PII. @param {import('pino').Logger} logger */
export function errorHandler(logger) {
  /** @param {unknown} err @param {Req} _req @param {Res} res @param {Next} _next */
  return (err, _req, res, _next) => {
    const appErr = toAppError(err);
    const requestId = reqId();
    if (!appErr) {
      const e = err instanceof Error ? err : new Error(String(err));
      logger.error({ err: { name: e.name, message: e.message, stack: e.stack } }, 'unhandled error');
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.', details: [], requestId },
      });
      return;
    }
    if (appErr.status >= 500) logger.error({ code: appErr.code }, 'server error');
    res
      .status(appErr.status)
      .json({ error: { code: appErr.code, message: appErr.message, details: appErr.details, requestId } });
  };
}

/** 404 for unknown routes, in the error envelope. */
export function notFoundHandler() {
  /** @param {Req} _req @param {Res} res */
  return (_req, res) => {
    res
      .status(404)
      .json({ error: { code: 'NOT_FOUND', message: 'Route not found.', details: [], requestId: reqId() } });
  };
}
