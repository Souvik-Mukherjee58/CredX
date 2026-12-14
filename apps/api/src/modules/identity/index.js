// identity module: authentication, sessions, members and invitations, and the tenantContext access loader.
import { AppError } from '@credx/contracts/errors';
import { z } from 'zod';
import { createSessions } from './sessions.js';
import { createAuthService } from './auth.service.js';
import { createMembersService } from './members.service.js';
import { identityRoutes } from './identity.routes.js';
import * as repo from './identity.repository.js';

/** Permissions cached by role version; a malformed cache entry is ignored and reloaded. */
const CachedAccess = z.object({ role: z.string(), permissions: z.array(z.string()) });

/** @param {string} raw */
function parseCached(raw) {
  try {
    const r = CachedAccess.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/**
 * @param {{ db: import('knex').Knex, redis: import('ioredis').Redis, config: import('../../config/index.js').Config,
 *   tokens: import('../../platform/tokens.js').TokenService, organizations: import('../organizations/index.js').OrganizationsService,
 *   clock: { now: () => Date } }} deps
 */
export function createIdentityModule({ db, redis, config, tokens, organizations, clock }) {
  const sessions = createSessions({ tokens, clock });
  const auth = createAuthService({ db, organizations, sessions, clock, hashCost: config.PASSWORD_HASH_COST });
  const members = createMembersService({ db, clock, webBaseUrl: config.WEB_BASE_URL });

  /**
   * tenantContext loader: active membership, active organization, current rv; permissions cached by role version.
   * @param {{ userId: string, orgId: string, roleVersion: number }} a
   * @returns {Promise<{ role: string, permissions: string[] }>}
   */
  async function loadAccess(a) {
    const m = await repo.findMembership(db, a.orgId, a.userId);
    if (!m || m.status !== 'ACTIVE') throw new AppError('UNAUTHENTICATED', 'Authentication required.');
    if (m.org_status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'Organization is suspended.');
    if (a.roleVersion < m.role_version) throw new AppError('TOKEN_EXPIRED', 'Access token is out of date.');
    const key = `perm:${a.orgId}:${a.userId}:${m.role_version}`;
    const cached = await redis.get(key);
    const hit = cached ? parseCached(cached) : null;
    if (hit) return hit;
    const access = { role: m.role_name, permissions: await repo.rolePermissions(db, m.role_id) };
    await redis.set(key, JSON.stringify(access), 'EX', 300);
    return access;
  }

  const routes = identityRoutes({ auth, sessions, members, db, config });
  return { routes, verifyAccess: tokens.verifyAccess, loadAccess };
}
