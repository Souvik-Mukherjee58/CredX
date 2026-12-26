// tenantContext access loader (08 pipeline step 7): active membership, active organization, current role version, and
// the role's permissions, in one round trip through the reviewed platform function credx_session_access (task 8: the
// check runs on every request, so it holds a pooled connection for one statement, not a transaction).
import { AppError } from '@credx/contracts/errors';

/** @param {{ db: import('knex').Knex }} deps */
export function createAccessLoader({ db }) {
  /**
   * @param {{ userId: string, orgId: string, roleVersion: number }} a
   * @returns {Promise<{ role: string, permissions: string[] }>}
   */
  return async function loadAccess(a) {
    const { rows } = await db.raw(
      'SELECT status, role_version, role_name, org_status, permissions FROM credx_session_access(?, ?)',
      [a.orgId, a.userId],
    );
    const m = rows[0];
    if (!m || m.status !== 'ACTIVE') throw new AppError('UNAUTHENTICATED', 'Authentication required.');
    if (m.org_status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'Organization is suspended.');
    if (a.roleVersion < m.role_version) throw new AppError('TOKEN_EXPIRED', 'Access token is out of date.');
    return { role: m.role_name, permissions: m.permissions };
  };
}
