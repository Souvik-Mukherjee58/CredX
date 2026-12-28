// HTTP routes of the identity module: sessions, invitations and members.
import { AppError } from '@credx/contracts/errors';
import { schemas } from '@credx/contracts';
import { z } from 'zod';
import { route, publicRoute } from '../../http/router.js';
import { sendData, sendList } from '../../http/respond.js';

/**
 * @typedef {{ auth: ReturnType<typeof import('./auth.service.js').createAuthService>,
 *   credentials: ReturnType<typeof import('./credentials.service.js').createCredentials>,
 *   passwordReset: ReturnType<typeof import('./password-reset.service.js').createPasswordReset>,
 *   sessions: ReturnType<typeof import('./sessions.js').createSessions>,
 *   members: ReturnType<typeof import('./members.service.js').createMembersService>,
 *   db: import('knex').Knex, config: import('../../config/index.js').Config }} IdentityParts
 */

const MemberChange = { params: schemas.IdParams, headers: schemas.IfMatchHeaders };

/** @param {IdentityParts} p */
export function identityRoutes({ auth, credentials, passwordReset, sessions, members, db, config }) {
  const cookieName = config.REFRESH_COOKIE_NAME;
  /** @type {import('express').CookieOptions} */
  const cookieOptions = {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/api/v1/auth',
  };
  const Cookie = z.string().min(1).max(200).optional();

  /** @param {import('express').Request} req */
  const client = (req) => ({ ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null });
  /** @param {import('express').Request} req */
  const presentedCookie = (req) => Cookie.parse(req.cookies?.[cookieName]);

  /** @param {import('express').Response} res @param {{ session: unknown, refreshToken: string }} issued @param {number} status */
  function sendSession(res, issued, status) {
    res.cookie(cookieName, issued.refreshToken, { ...cookieOptions, maxAge: 7 * 24 * 3600 * 1000 });
    sendData(res, status, issued.session);
  }

  /** @param {'deactivate' | 'reactivate'} verb */
  const statusRoute = (verb) =>
    route({
      method: 'post',
      path: `/users/{id}/${verb}`,
      access: 'users:manage',
      tenantScoped: true,
      idempotent: 200,
      schemas: MemberChange,
      handler: async (req, res) => {
        const change = { targetId: req.valid.params.id, version: req.valid.headers['if-match'] };
        const m = await members[verb](req.auth, change);
        sendData(res, 200, m, m.version);
      },
    });

  return [
    publicRoute({
      method: 'post',
      path: '/auth/register-organization',
      schemas: { body: schemas.RegisterOrganizationRequest },
      handler: async (req, res) => sendSession(res, await auth.register(req.valid.body, client(req)), 201),
    }),
    publicRoute({
      method: 'post',
      path: '/auth/login',
      schemas: { body: schemas.LoginRequest },
      handler: async (req, res) => sendSession(res, await auth.login(req.valid.body, client(req)), 200),
    }),
    publicRoute({
      method: 'post',
      path: '/auth/refresh',
      limit: 'refresh',
      schemas: { headers: schemas.CsrfHeaders },
      handler: async (req, res) => {
        const presented = presentedCookie(req);
        if (!presented) throw new AppError('UNAUTHENTICATED', 'Authentication required.');
        sendSession(res, await sessions.rotate(db, presented, client(req)), 200);
      },
    }),
    route({
      method: 'post',
      path: '/auth/logout',
      access: 'session',
      schemas: { headers: schemas.CsrfHeaders },
      handler: async (req, res) => {
        await sessions.logout(db, presentedCookie(req), req.auth);
        res.clearCookie(cookieName, cookieOptions).status(204).end();
      },
    }),
    route({
      method: 'post',
      path: '/auth/logout-all',
      access: 'session',
      handler: async (req, res) => {
        await sessions.logoutAll(db, req.auth);
        res.clearCookie(cookieName, cookieOptions).status(204).end();
      },
    }),
    route({
      method: 'post',
      path: '/auth/password',
      access: 'session',
      limit: 'credentials',
      schemas: { headers: schemas.CsrfHeaders, body: schemas.PasswordChangeRequest },
      handler: async (req, res) => {
        await credentials.changePassword(req.auth, req.valid.body);
        res.status(204).end();
      },
    }),
    publicRoute({
      method: 'post',
      path: '/auth/password-reset/confirm',
      schemas: { body: schemas.PasswordResetRequest },
      handler: async (req, res) => {
        await passwordReset.resetPassword(req.valid.body);
        res.status(204).end();
      },
    }),
    route({
      method: 'post',
      path: '/auth/invitations',
      access: 'users:invite',
      tenantScoped: true,
      schemas: { body: schemas.InvitationCreate },
      handler: async (req, res) => sendData(res, 201, await members.invite(req.auth, req.valid.body)),
    }),
    publicRoute({
      method: 'post',
      path: '/auth/invitations/accept',
      schemas: { body: schemas.AcceptInvitationRequest },
      handler: async (req, res) =>
        sendSession(res, await auth.acceptInvitation(req.valid.body, client(req)), 201),
    }),
    route({
      method: 'get',
      path: '/users',
      access: 'users:read',
      tenantScoped: true,
      schemas: { query: schemas.ListQuery },
      handler: async (req, res) => sendList(res, await members.list(req.valid.query), req.valid.query.limit),
    }),
    route({
      method: 'post',
      path: '/users',
      access: 'users:manage',
      tenantScoped: true,
      schemas: { body: schemas.UserCreateRequest },
      handler: async (req, res) => sendData(res, 202, await members.invite(req.auth, req.valid.body)),
    }),
    route({
      method: 'patch',
      path: '/users/{id}/role',
      access: 'users:manage',
      tenantScoped: true,
      schemas: { ...MemberChange, body: schemas.RoleChangeRequest },
      handler: async (req, res) => {
        const change = {
          targetId: req.valid.params.id,
          version: req.valid.headers['if-match'],
          role: req.valid.body.role,
        };
        const m = await members.changeRole(req.auth, change);
        sendData(res, 200, m, m.version);
      },
    }),
    statusRoute('deactivate'),
    statusRoute('reactivate'),
  ];
}
