// identity module: authentication, sessions, members and invitations, and the tenantContext access loader.
import { createSessions } from './sessions.js';
import { createCredentials } from './credentials.service.js';
import { createPasswordReset } from './password-reset.service.js';
import { createAuthService } from './auth.service.js';
import { createMembersService } from './members.service.js';
import { createAccessLoader } from './access.service.js';
import { identityRoutes } from './identity.routes.js';

/**
 * Member access for other modules: the locked read, the members holding a permission, their names, and the access-change hook.
 * @typedef {Pick<ReturnType<typeof createMembersService>, 'lockAccess' | 'withPermission' | 'namesOf' | 'onAccessChange'>} MembersAccess
 */

/**
 * @param {{ db: import('knex').Knex, redis: import('ioredis').Redis, config: import('../../config/index.js').Config,
 *   tokens: import('../../platform/tokens.js').TokenService, organizations: import('../organizations/index.js').OrganizationsService,
 *   clock: { now: () => Date } }} deps
 */
export function createIdentityModule({ db, config, tokens, organizations, clock }) {
  const sessions = createSessions({ tokens, clock });
  const hashCost = config.PASSWORD_HASH_COST;
  const credentials = createCredentials({ db, clock, hashCost });
  const passwordReset = createPasswordReset({ db, clock, hashCost });
  const auth = createAuthService({ db, organizations, sessions, credentials, clock, hashCost });
  const members = createMembersService({ db, clock, webBaseUrl: config.WEB_BASE_URL });
  const routes = identityRoutes({ auth, credentials, passwordReset, sessions, members, db, config });
  /** @type {MembersAccess} */
  const service = {
    lockAccess: members.lockAccess,
    withPermission: members.withPermission,
    namesOf: members.namesOf,
    onAccessChange: members.onAccessChange,
  };
  return { routes, service, verifyAccess: tokens.verifyAccess, loadAccess: createAccessLoader({ db }) };
}
