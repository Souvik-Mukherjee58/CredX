// organizations module: the tenant row, its settings, its wrapped data key (FR-ORG-02, FR-ORG-03, NFR-FIN-05).
import { AppError, businessRule, duplicate, notFound } from '@credx/contracts/errors';
import { schemas } from '@credx/contracts';
import { uuidv7 } from '../../platform/ids.js';
import { inTenantTx, isUniqueViolation } from '../../platform/db.js';
import { sendData, ifMatch } from '../../http/router.js';
import * as audit from '../audit/index.js';

/** @param {any} row */
export function toOrganizationDto(row) {
  return {
    id: row.id,
    name: row.name,
    legalName: row.legal_name,
    slug: row.slug,
    registrationIdentifiers: row.registration_identifiers ?? {},
    currency: row.currency,
    timeZone: row.time_zone,
    status: row.status,
    financialSettingsLocked: row.financial_settings_locked_at !== null,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** @param {any} current @param {Record<string, any>} patch */
function changesFinancialSettings(current, patch) {
  const currency = patch.currency !== undefined && patch.currency !== current.currency;
  const zone = patch.timeZone !== undefined && patch.timeZone !== current.time_zone;
  return currency || zone;
}

/** @param {any} current @param {Record<string, any>} patch */
function mergeSettings(current, patch) {
  return {
    name: patch.name ?? current.name,
    legal_name: patch.legalName ?? current.legal_name,
    registration_identifiers: JSON.stringify(
      patch.registrationIdentifiers ?? current.registration_identifiers,
    ),
    currency: patch.currency ?? current.currency,
    time_zone: patch.timeZone ?? current.time_zone,
  };
}

/** @param {{ db: import('knex').Knex, keyRing: import('../../platform/crypto.js').KeyRing }} deps */
export function createOrganizationsModule({ db, keyRing }) {
  const service = {
    /**
     * Inserts the tenant, its wrapped key and audit chain head inside the caller's transaction (FR-IAM-01).
     * @param {import('knex').Knex.Transaction} tx
     * @param {{ name: string, slug: string, currency: string, timeZone: string }} input
     */
    async create(tx, input) {
      const id = uuidv7();
      const key = keyRing.newTenantKey();
      try {
        const [row] = await tx('organizations')
          .insert({
            id,
            name: input.name,
            slug: input.slug,
            currency: input.currency,
            time_zone: input.timeZone,
            dek_wrapped: key.wrapped,
            dek_key_id: key.keyId,
          })
          .returning('*');
        await audit.createChain(tx, id);
        return row;
      } catch (err) {
        if (isUniqueViolation(err, 'uq_organizations_slug'))
          throw duplicate('Organization slug is already taken.');
        throw err;
      }
    },
    /** @param {import('knex').Knex | import('knex').Knex.Transaction} q @param {string} id */
    findById: (q, id) => q('organizations').where({ id }).first(),
    /** @param {import('knex').Knex | import('knex').Knex.Transaction} q @param {string} slug */
    findBySlug: (q, slug) => q('organizations').where({ slug }).first(),
    /** Locks currency and time zone on the tenant's first application. @param {import('knex').Knex.Transaction} tx @param {string} orgId */
    async lockFinancialSettings(tx, orgId) {
      await tx('organizations')
        .where({ id: orgId })
        .whereNull('financial_settings_locked_at')
        .update({ financial_settings_locked_at: tx.fn.now() });
    },
    /** The tenant's data-encryption key. @param {import('knex').Knex.Transaction} tx @param {string} orgId @returns {Promise<Buffer>} */
    async dataKey(tx, orgId) {
      const row = await tx('organizations').where({ id: orgId }).first('dek_wrapped');
      if (!row) throw notFound('Organization');
      return keyRing.unwrap(orgId, row.dek_wrapped);
    },
    /** @param {import('knex').Knex.Transaction} tx @param {string} orgId */
    async currency(tx, orgId) {
      const row = await tx('organizations').where({ id: orgId }).first('currency', 'time_zone');
      return {
        currency: /** @type {string} */ (row.currency),
        timeZone: /** @type {string} */ (row.time_zone),
      };
    },
    getCurrent() {
      return inTenantTx(db, async (tx, orgId) => toOrganizationDto(await service.findById(tx, orgId)));
    },
    /**
     * @param {number} version @param {Record<string, any>} patch @param {string} actorId
     */
    updateCurrent(version, patch, actorId) {
      return inTenantTx(db, async (tx, orgId) => {
        const current = await tx('organizations').where({ id: orgId }).forUpdate().first();
        if (current.version !== version)
          throw new AppError('VERSION_MISMATCH', 'Organization was changed by someone else.');
        if (changesFinancialSettings(current, patch) && current.financial_settings_locked_at) {
          throw businessRule('Currency and time zone are locked once an application exists.');
        }
        const [row] = await tx('organizations')
          .where({ id: orgId })
          .update({ ...mergeSettings(current, patch), version: current.version + 1 })
          .returning('*');
        const dto = toOrganizationDto(row);
        await audit.record(tx, {
          orgId,
          actorId,
          action: 'organization.updated',
          entityType: 'organization',
          entityId: orgId,
          before: toOrganizationDto(current),
          after: dto,
        });
        return dto;
      });
    },
  };

  /** @type {import('../../http/router.js').RouteDef[]} */
  const routes = [
    {
      method: 'get',
      path: '/organizations/current',
      access: 'org:read',
      tenantScoped: true,
      handler: async (_req, res) => {
        const org = await service.getCurrent();
        sendData(res, 200, org, org.version);
      },
    },
    {
      method: 'patch',
      path: '/organizations/current',
      access: 'org:update',
      tenantScoped: true,
      schemas: { body: schemas.OrganizationUpdate },
      handler: async (req, res) => {
        const org = await service.updateCurrent(ifMatch(req), req.valid.body, req.auth.userId);
        sendData(res, 200, org, org.version);
      },
    },
  ];
  return { service, routes };
}
/** @typedef {ReturnType<typeof createOrganizationsModule>['service']} OrganizationsService */
