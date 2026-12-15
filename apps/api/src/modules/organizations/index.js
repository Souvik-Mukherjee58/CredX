// organizations module: the tenant row, its settings, its wrapped data key (FR-ORG-02, FR-ORG-03, NFR-FIN-05).
import { schemas } from '@credx/contracts';
import { route } from '../../http/router.js';
import { sendData } from '../../http/respond.js';
import { createOrganizationsService, toOrganizationDto } from './organizations.service.js';

export { toOrganizationDto };
export { rotateMasterKey } from './key-rotation.service.js';
/** @typedef {import('./organizations.service.js').OrganizationsService} OrganizationsService */

/** @param {{ db: import('knex').Knex, keyRing: import('../../platform/crypto.js').KeyRing }} deps */
export function createOrganizationsModule(deps) {
  const service = createOrganizationsService(deps);
  const routes = [
    route({
      method: 'get',
      path: '/organizations/current',
      access: 'org:read',
      tenantScoped: true,
      handler: async (_req, res) => {
        const org = await service.getCurrent();
        sendData(res, 200, org, org.version);
      },
    }),
    route({
      method: 'patch',
      path: '/organizations/current',
      access: 'org:update',
      tenantScoped: true,
      schemas: { body: schemas.OrganizationUpdate, headers: schemas.IfMatchHeaders },
      handler: async (req, res) => {
        const org = await service.updateCurrent(
          req.valid.headers['if-match'],
          req.valid.body,
          req.auth.userId,
        );
        sendData(res, 200, org, org.version);
      },
    }),
  ];
  return { service, routes };
}
