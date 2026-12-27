// HS256 access tokens (ADR-0011). Claims: sub, org, sid (the session: a refresh-token family), rv, jti, iat, exp.
import jwt from 'jsonwebtoken';
import { AppError } from '@credx/contracts/errors';
import { uuidv7, isUuid } from './ids.js';

/** @param {{ key: string, issuer: string, ttlSeconds: number }} opts */
export function createTokenService({ key, issuer, ttlSeconds }) {
  const secret = Buffer.from(key, 'base64');
  return {
    ttlSeconds,
    /** @param {{ userId: string, orgId: string, sessionId: string, roleVersion: number }} claims */
    signAccess({ userId, orgId, sessionId, roleVersion }) {
      return jwt.sign({ org: orgId, sid: sessionId, rv: roleVersion }, secret, {
        algorithm: 'HS256',
        subject: userId,
        issuer,
        jwtid: uuidv7(),
        expiresIn: ttlSeconds,
      });
    },
    /** @param {string} token @returns {{ userId: string, orgId: string, sessionId: string, roleVersion: number, jti: string }} */
    verifyAccess(token) {
      /** @type {string | jwt.JwtPayload} */
      let payload;
      try {
        payload = jwt.verify(token, secret, { algorithms: ['HS256'], issuer });
      } catch (err) {
        if (err instanceof jwt.TokenExpiredError)
          throw new AppError('TOKEN_EXPIRED', 'Access token expired.');
        throw new AppError('UNAUTHENTICATED', 'Authentication required.');
      }
      if (
        typeof payload === 'string' ||
        !isUuid(payload.sub) ||
        !isUuid(payload.org) ||
        !Number.isInteger(payload.rv)
      ) {
        throw new AppError('UNAUTHENTICATED', 'Authentication required.');
      }
      // Issued by a release that did not name the session: a refresh gives the client a token that does.
      if (payload.sid === undefined) throw new AppError('TOKEN_EXPIRED', 'Access token is out of date.');
      if (!isUuid(payload.sid)) throw new AppError('UNAUTHENTICATED', 'Authentication required.');
      return {
        userId: payload.sub,
        orgId: payload.org,
        sessionId: payload.sid,
        roleVersion: payload.rv,
        jti: String(payload.jti),
      };
    },
  };
}
/** @typedef {ReturnType<typeof createTokenService>} TokenService */
