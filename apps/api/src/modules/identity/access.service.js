// tenantContext access loader (08 pipeline step 7): a session that is still alive, current role version, and the role's
// permissions, in one round trip through the reviewed platform function credx_live_session (the
// check runs on every request, so it holds a pooled connection for one statement, not a transaction). The answer is never
// kept: a session that has ended opens nothing on the very next request.
import { AppError } from '@credx/contracts/errors';
import * as repo from './identity.repository.js';

/** @param {{ db: import('knex').Knex }} deps */
export function createAccessLoader({ db }) {
  /**
   * @param {{ userId: string, orgId: string, sessionId: string, roleVersion: number }} a
   * @returns {Promise<{ role: string, permissions: string[] }>}
   */
  return async function loadAccess(a) {
    const m = await repo.sessionAccess(db, a.orgId, a);
    // TOKEN_EXPIRED makes a client try its refresh token once, and that answer settles whether it is signed in.
    if (!m?.alive) throw new AppError('TOKEN_EXPIRED', 'Your session has ended.');
    if (a.roleVersion < m.role_version) throw new AppError('TOKEN_EXPIRED', 'Access token is out of date.');
    return { role: m.role_name, permissions: m.permissions };
  };
}
