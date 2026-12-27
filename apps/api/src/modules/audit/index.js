// audit module (leaf): every module calls audit.record(tx, event) inside its own transaction (NFR-FIN-07, FR-AUD-01).
// Its only route verifies the tenant's hash chain (FR-AUD-02).
import { inTenantTx } from '../../platform/db.js';
import { recordOccurrence } from '../../platform/timings.js';
import { route } from '../../http/router.js';
import { sendData } from '../../http/respond.js';
import { AUDIT_CHECK_FAILED, verifyChain } from './audit.service.js';

export { record, createChain, verifyChain, verifyPlatformChain, eventsFor } from './audit.service.js';
/** @typedef {import('./audit.service.js').AuditEvent} AuditEvent */

/** @param {{ db: import('knex').Knex }} deps */
export function createAuditModule({ db }) {
  async function verifyCurrent() {
    const result = await inTenantTx(db, (tx, orgId) => verifyChain(tx, orgId));
    if (!result.valid) recordOccurrence(AUDIT_CHECK_FAILED);
    return result;
  }
  const routes = [
    route({
      method: 'get',
      path: '/audit-events/verify',
      access: 'audit:read',
      tenantScoped: true,
      handler: async (_req, res) => sendData(res, 200, await verifyCurrent()),
    }),
  ];
  return { routes, service: { verifyCurrent } };
}
