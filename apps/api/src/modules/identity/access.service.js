// tenantContext access loader (08 pipeline step 7): active membership, active organization, current role version;
// permissions cached in Redis by role version, so a role change takes effect at once.
import { AppError } from '@credx/contracts/errors';
import { z } from 'zod';
import * as repo from './identity.repository.js';

/** A malformed cache entry is ignored and reloaded. */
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

/** @param {{ db: import('knex').Knex, redis: import('ioredis').Redis }} deps */
export function createAccessLoader({ db, redis }) {
  /**
   * @param {{ userId: string, orgId: string, roleVersion: number }} a
   * @returns {Promise<{ role: string, permissions: string[] }>}
   */
  return async function loadAccess(a) {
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
  };
}
