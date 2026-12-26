// tenantContext access loader (08 pipeline step 7): active membership, active organization, current role version;
// permissions cached in Redis by role version, so a role change takes effect at once.
import { AppError } from '@credx/contracts/errors';
import { z } from 'zod';
import * as repo from './identity.repository.js';
import { withTimeout } from '../../platform/timeout.js';
import { inOrgTx } from '../../platform/db.js';

const REDIS_TIMEOUT_MS = 250;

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
    // Inside the token's tenant: row-level security shows only that tenant's membership and organization.
    const m = await inOrgTx(db, a.orgId, (tx) => repo.findMembership(tx, a.orgId, a.userId));
    if (!m || m.status !== 'ACTIVE') throw new AppError('UNAUTHENTICATED', 'Authentication required.');
    if (m.org_status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'Organization is suspended.');
    if (a.roleVersion < m.role_version) throw new AppError('TOKEN_EXPIRED', 'Access token is out of date.');
    const key = `perm:${a.orgId}:${a.userId}:${m.role_version}`;
    // The cache is an optimisation: with Redis down or slow, permissions come from Postgres (ADR-0021).
    const cached = await withTimeout(redis.get(key), REDIS_TIMEOUT_MS, 'redis').catch(() => null);
    const hit = cached ? parseCached(cached) : null;
    if (hit) return hit;
    const permissions = await inOrgTx(db, a.orgId, (tx) => repo.rolePermissions(tx, m.role_id));
    const access = { role: m.role_name, permissions };
    await withTimeout(redis.set(key, JSON.stringify(access), 'EX', 300), REDIS_TIMEOUT_MS, 'redis').catch(
      () => null,
    );
    return access;
  };
}
