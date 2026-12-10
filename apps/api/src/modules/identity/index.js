// identity module: authentication, sessions, members and invitations, and the tenantContext access loader.
import { AppError } from '@credx/contracts/errors';
import { schemas } from '@credx/contracts';
import { sendData, sendList, ifMatch } from '../../http/router.js';
import { createSessions, requireCsrf } from './sessions.js';
import { createAuthService } from './auth.service.js';
import { createMembersService } from './members.service.js';
import * as repo from './identity.repository.js';

/**
 * @param {{ db: import('knex').Knex, redis: import('ioredis').Redis, config: import('../../config/index.js').Config,
 *   tokens: import('../../platform/tokens.js').TokenService, organizations: import('../organizations/index.js').OrganizationsService,
 *   clock: { now: () => Date } }} deps
 */
export function createIdentityModule({ db, redis, config, tokens, organizations, clock }) {
  const sessions = createSessions({ tokens, clock });
  const auth = createAuthService({ db, organizations, sessions, clock, hashCost: config.PASSWORD_HASH_COST });
  const members = createMembersService({ db, clock, webBaseUrl: config.WEB_BASE_URL });
  const cookieName = config.REFRESH_COOKIE_NAME;
  const cookieOptions = /** @type {const} */ ({
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/api/v1/auth',
  });

  /**
   * tenantContext loader: active membership, active organization, current rv; permissions cached by role version.
   * @param {{ userId: string, orgId: string, roleVersion: number }} a
   */
  async function loadAccess(a) {
    const m = await repo.findMembership(db, a.orgId, a.userId);
    if (!m || m.status !== 'ACTIVE') throw new AppError('UNAUTHENTICATED', 'Authentication required.');
    if (m.org_status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'Organization is suspended.');
    if (a.roleVersion < m.role_version) throw new AppError('TOKEN_EXPIRED', 'Access token is out of date.');
    const key = `perm:${a.orgId}:${a.userId}:${m.role_version}`;
    const cached = await redis.get(key);
    if (cached) return JSON.parse(cached);
    const access = { role: m.role_name, permissions: await repo.rolePermissions(db, m.role_id) };
    await redis.set(key, JSON.stringify(access), 'EX', 300);
    return access;
  }

  /** @param {import('express').Response} res @param {{ session: unknown, refreshToken: string }} issued @param {number} status */
  function sendSession(res, issued, status) {
    res.cookie(cookieName, issued.refreshToken, { ...cookieOptions, maxAge: 7 * 24 * 3600 * 1000 });
    sendData(res, status, issued.session);
  }

  /** @param {any} req */
  const client = (req) => ({ ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null });
  const pageQuery = schemas.ListQuery;

  /** @type {import('../../http/router.js').RouteDef[]} */
  const routes = [
    {
      method: 'post',
      path: '/auth/register-organization',
      access: 'public',
      schemas: { body: schemas.RegisterOrganizationRequest },
      handler: async (req, res) => sendSession(res, await auth.register(req.valid.body, client(req)), 201),
    },
    {
      method: 'post',
      path: '/auth/login',
      access: 'public',
      schemas: { body: schemas.LoginRequest },
      handler: async (req, res) => sendSession(res, await auth.login(req.valid.body, client(req)), 200),
    },
    {
      method: 'post',
      path: '/auth/refresh',
      access: 'public',
      handler: async (req, res) => {
        requireCsrf(req.get('x-csrf'));
        const presented = req.cookies?.[cookieName];
        if (!presented) throw new AppError('UNAUTHENTICATED', 'Authentication required.');
        sendSession(res, await sessions.rotate(db, presented, client(req)), 200);
      },
    },
    {
      method: 'post',
      path: '/auth/logout',
      access: 'session',
      handler: async (req, res) => {
        requireCsrf(req.get('x-csrf'));
        await sessions.logout(db, req.cookies?.[cookieName], req.auth);
        res.clearCookie(cookieName, cookieOptions).status(204).end();
      },
    },
    {
      method: 'post',
      path: '/auth/logout-all',
      access: 'session',
      handler: async (req, res) => {
        await sessions.logoutAll(db, req.auth);
        res.clearCookie(cookieName, cookieOptions).status(204).end();
      },
    },
    {
      method: 'post',
      path: '/auth/invitations',
      access: 'users:invite',
      tenantScoped: true,
      schemas: { body: schemas.InvitationCreate },
      handler: async (req, res) => sendData(res, 201, await members.invite(req.auth, req.valid.body)),
    },
    {
      method: 'post',
      path: '/auth/invitations/accept',
      access: 'public',
      schemas: { body: schemas.AcceptInvitationRequest },
      handler: async (req, res) =>
        sendSession(res, await auth.acceptInvitation(req.valid.body, client(req)), 201),
    },
    {
      method: 'get',
      path: '/users',
      access: 'users:read',
      tenantScoped: true,
      schemas: { query: pageQuery },
      handler: async (req, res) => {
        const { data, nextCursor } = await members.list(req.valid.query);
        sendList(res, data, nextCursor, req.valid.query.limit);
      },
    },
    {
      method: 'post',
      path: '/users',
      access: 'users:manage',
      tenantScoped: true,
      schemas: { body: schemas.UserCreateRequest },
      handler: async (req, res) => sendData(res, 202, await members.invite(req.auth, req.valid.body)),
    },
    {
      method: 'patch',
      path: '/users/{id}/role',
      access: 'users:manage',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, body: schemas.RoleChangeRequest },
      handler: async (req, res) => {
        const m = await members.changeRole(req.auth, req.valid.params.id, req.valid.body.role, ifMatch(req));
        sendData(res, 200, m, m.version);
      },
    },
    {
      method: 'post',
      path: '/users/{id}/deactivate',
      access: 'users:manage',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        const m = await members.deactivate(req.auth, req.valid.params.id, ifMatch(req));
        sendData(res, 200, m, m.version);
      },
    },
  ];

  return { routes, verifyAccess: tokens.verifyAccess, loadAccess };
}
