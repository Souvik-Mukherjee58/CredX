// reporting (dashboard) module: reads through other modules' query services, owns no writes (FR-RPT-01).
import { inTenantTx } from '../../platform/db.js';
import { sendData } from '../../http/router.js';

/**
 * @param {{ db: import('knex').Knex, borrowers: import('../borrowers/index.js').BorrowersService,
 *   applications: import('../loan-applications/index.js').LoanApplicationsService, clock: { now: () => Date } }} deps
 */
export function createDashboardModule({ db, borrowers, applications, clock }) {
  function summary() {
    return inTenantTx(db, async (tx, orgId) => ({
      applicationsByStatus: await applications.countsByStatus(tx, orgId),
      borrowersTotal: await borrowers.count(tx, orgId),
      generatedAt: clock.now().toISOString(),
    }));
  }
  /** @type {import('../../http/router.js').RouteDef[]} */
  const routes = [
    {
      method: 'get',
      path: '/dashboard/summary',
      access: 'dashboard:read',
      tenantScoped: true,
      handler: async (_req, res) => sendData(res, 200, await summary()),
    },
  ];
  return { routes, service: { summary } };
}
