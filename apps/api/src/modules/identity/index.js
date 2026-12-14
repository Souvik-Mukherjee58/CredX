// identity module: authentication, sessions, members and invitations, and the tenantContext access loader.
import { createSessions } from './sessions.js';
import { createAuthService } from './auth.service.js';
import { createMembersService } from './members.service.js';
import { createAccessLoader } from './access.service.js';
import { identityRoutes } from './identity.routes.js';

/**
 * @param {{ db: import('knex').Knex, redis: import('ioredis').Redis, config: import('../../config/index.js').Config,
 *   tokens: import('../../platform/tokens.js').TokenService, organizations: import('../organizations/index.js').OrganizationsService,
 *   clock: { now: () => Date } }} deps
 */
export function createIdentityModule({ db, redis, config, tokens, organizations, clock }) {
  const sessions = createSessions({ tokens, clock });
  const auth = createAuthService({ db, organizations, sessions, clock, hashCost: config.PASSWORD_HASH_COST });
  const members = createMembersService({ db, clock, webBaseUrl: config.WEB_BASE_URL });
  const routes = identityRoutes({ auth, sessions, members, db, config });
  return { routes, verifyAccess: tokens.verifyAccess, loadAccess: createAccessLoader({ db, redis }) };
}
