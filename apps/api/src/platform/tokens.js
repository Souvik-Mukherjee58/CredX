// HS256 access tokens (ADR-0011). Claims: sub, org, rv, jti, iat, exp.
import jwt from 'jsonwebtoken';
import { AppError } from '@credx/contracts/errors';
import { uuidv7, isUuid } from './ids.js';

/** @param {{ key: string, issuer: string, ttlSeconds: number }} opts */
export function createTokenService({ key, issuer, ttlSeconds }) {
  const secret = Buffer.from(key, 'base64');
  return {
    ttlSeconds,
    /** @param {{ userId: string, orgId: string, roleVersion: number }} claims */
    signAccess({ userId, orgId, roleVersion }) {
      return jwt.sign({ org: orgId, rv: roleVersion }, secret, {
        algorithm: 'HS256',
        subject: userId,
        issuer,
        jwtid: uuidv7(),
        expiresIn: ttlSeconds,
      });
    },
    /** @param {string} token @returns {{ userId: string, orgId: string, roleVersion: number, jti: string }} */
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
      return { userId: payload.sub, orgId: payload.org, roleVersion: payload.rv, jti: String(payload.jti) };
    },
  };
}
/** @typedef {ReturnType<typeof createTokenService>} TokenService */
