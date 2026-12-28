// HTTP and platform guards that integration tests cannot reach: request state used out of order, a tenant query
// without a tenant, access tokens with the wrong payload shape, logger context, multipart edge cases.
import jwt from 'jsonwebtoken';
import { Writable } from 'node:stream';
import { stateOf, claimsOf, authOf, validOf } from '../../src/http/request-state.js';
import {
  requireOrgId,
  runWithContext,
  extendContext,
  MissingTenantContextError,
} from '../../src/platform/context.js';
import { createTokenService } from '../../src/platform/tokens.js';
import { createLogger } from '../../src/platform/logger.js';
import { boundaryOf, parseMultipart } from '../../src/modules/documents/multipart.js';
import { assertVersion } from '../../src/platform/concurrency.js';

/** A request object for the WeakMap-backed state (only identity matters). */
const fakeReq = () => /** @type {import('express').Request} */ (/** @type {unknown} */ ({}));

describe('request state', () => {
  it('fails loudly when a handler reads claims or auth before the pipeline set them', () => {
    const req = fakeReq();
    expect(() => claimsOf(req)).toThrow('authenticate() has not run');
    expect(() => authOf(req)).toThrow('tenantContext() has not run');
    expect(validOf(req)).toEqual({
      body: undefined,
      query: undefined,
      params: undefined,
      headers: undefined,
    });
  });

  it('keeps one state object per request', () => {
    const req = fakeReq();
    stateOf(req).claims = { userId: 'u', orgId: 'o', sessionId: 's', roleVersion: 1, jti: 'j' };
    expect(claimsOf(req).userId).toBe('u');
    expect(stateOf(req)).toBe(stateOf(req));
  });
});

describe('NFR-SEC-01 tenant context', () => {
  it('refuses a tenant query when no tenant is in the context', () => {
    expect(() => requireOrgId()).toThrow(MissingTenantContextError);
    runWithContext({ requestId: 'r' }, () => expect(() => requireOrgId()).toThrow(MissingTenantContextError));
  });

  it('returns the tenant once tenantContext extended the context; extending outside a request is a no-op', () => {
    extendContext({ orgId: 'nowhere' });
    expect(() => requireOrgId()).toThrow(MissingTenantContextError);
    runWithContext({ requestId: 'r' }, () => {
      extendContext({ orgId: 'org-1' });
      expect(requireOrgId()).toBe('org-1');
    });
  });
});

describe('ADR-0011 access token checks', () => {
  const key = Buffer.alloc(32, 3).toString('base64');
  const tokens = createTokenService({ key, issuer: 'credx-test', ttlSeconds: 60 });
  const secret = Buffer.from(key, 'base64');

  it('rejects a token whose payload is a plain string, or lacks a UUID org claim', () => {
    const stringPayload = jwt.sign('just-a-string', secret, { algorithm: 'HS256' });
    expect(() => tokens.verifyAccess(stringPayload)).toThrow('Authentication required.');
    const noOrg = jwt.sign({ rv: 1 }, secret, { algorithm: 'HS256', subject: 'x', issuer: 'credx-test' });
    expect(() => tokens.verifyAccess(noOrg)).toThrow('Authentication required.');
  });

  it('reports an expired token as TOKEN_EXPIRED and another issuer as UNAUTHENTICATED', () => {
    const expired = jwt.sign({ org: 'x', rv: 1, exp: 1 }, secret, {
      algorithm: 'HS256',
      issuer: 'credx-test',
    });
    expect(() => tokens.verifyAccess(expired)).toThrow(expect.objectContaining({ code: 'TOKEN_EXPIRED' }));
    const other = jwt.sign({ org: 'x', rv: 1 }, secret, { algorithm: 'HS256', issuer: 'someone-else' });
    expect(() => tokens.verifyAccess(other)).toThrow(expect.objectContaining({ code: 'UNAUTHENTICATED' }));
  });

  it('treats a token that names no session as expired, and a malformed session as invalid', () => {
    const id = '01900000-0000-7000-8000-000000000001';
    const withSid = (/** @type {object} */ sid) =>
      jwt.sign({ org: id, rv: 1, ...sid }, secret, { algorithm: 'HS256', subject: id, issuer: 'credx-test' });
    const codeOf = (/** @type {string} */ token) => {
      try {
        return tokens.verifyAccess(token).sessionId;
      } catch (err) {
        return /** @type {import('@credx/contracts/errors').AppError} */ (err).code;
      }
    };
    expect(codeOf(withSid({}))).toBe('TOKEN_EXPIRED');
    expect(codeOf(withSid({ sid: 'x' }))).toBe('UNAUTHENTICATED');
    expect(codeOf(withSid({ sid: id }))).toBe(id);
  });
});

describe('NFR-OBS-01 logger context', () => {
  it('adds requestId and orgId inside a request and nothing outside', () => {
    /** @type {string[]} */
    const lines = [];
    const destination = new Writable({
      write(chunk, _e, cb) {
        lines.push(chunk.toString());
        cb();
      },
    });
    const logger = createLogger({ level: 'info', destination });
    logger.info('outside');
    runWithContext({ requestId: 'req-1', orgId: 'org-1' }, () => logger.info('inside'));
    const [outside, inside] = lines.map((l) => JSON.parse(l));
    expect(outside.requestId).toBeUndefined();
    expect(inside).toMatchObject({ requestId: 'req-1', orgId: 'org-1' });
    expect(createLogger({ level: 'silent' }).level).toBe('silent');
  });
});

describe('FR-DOC-01 multipart edge cases', () => {
  it('reads a quoted boundary and refuses a non-multipart content type', () => {
    expect(boundaryOf('multipart/form-data; boundary="abc def"')).toBe('abc def');
    expect(() => boundaryOf('application/json')).toThrow('Expected multipart/form-data.');
    expect(() => boundaryOf('multipart/form-data')).toThrow('Expected multipart/form-data.');
  });

  it('skips parts without headers or names, and an unterminated last part', () => {
    const body = Buffer.from(
      [
        '--b',
        'no-header-separator',
        '--b',
        'Content-Type: text/plain',
        '',
        'nameless',
        '--b',
        'Content-Disposition: form-data; name="x"',
        '',
        'tail',
      ].join('\r\n'),
    );
    expect(parseMultipart(body, 'b')).toEqual({ fields: {}, file: null });
  });
});

describe('FR-APP-04 optimistic concurrency', () => {
  it('accepts the current version and refuses any other with VERSION_MISMATCH', () => {
    expect(() => assertVersion(3, 3)).not.toThrow();
    expect(() => assertVersion(3, 2)).toThrow(
      expect.objectContaining({ code: 'VERSION_MISMATCH', status: 409 }),
    );
  });
});
