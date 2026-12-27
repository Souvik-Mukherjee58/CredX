// organizations service: the tenant row, its settings and its wrapped data key (FR-ORG-02, NFR-FIN-05).
import { AppError, businessRule, duplicate, notFound } from '@credx/contracts/errors';
import { uuidv7 } from '../../platform/ids.js';
import { inTenantTx, isUniqueViolation, setTenant } from '../../platform/db.js';
import * as repo from './organizations.repository.js';
import * as audit from '../audit/index.js';

/** @typedef {import('./organizations.repository.js').OrganizationRow} OrganizationRow */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').OrganizationUpdate>} OrganizationPatch */
/** @typedef {import('knex').Knex.Transaction} Tx */

/** @param {OrganizationRow} row @returns {import('@credx/contracts/responses').Organization} */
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

/** @param {OrganizationRow} current @param {OrganizationPatch} patch */
const changesCurrency = (current, patch) =>
  patch.currency !== undefined && patch.currency !== current.currency;

/** @param {OrganizationRow} current @param {OrganizationPatch} patch */
const changesTimeZone = (current, patch) =>
  patch.timeZone !== undefined && patch.timeZone !== current.time_zone;

/** @param {OrganizationRow} current @param {OrganizationPatch} patch @returns {repo.SettingsColumns} */
function mergeSettings(current, patch) {
  return {
    name: patch.name ?? current.name,
    legal_name: patch.legalName === undefined ? current.legal_name : patch.legalName,
    registration_identifiers: JSON.stringify(
      patch.registrationIdentifiers ?? current.registration_identifiers,
    ),
    currency: patch.currency ?? current.currency,
    time_zone: patch.timeZone ?? current.time_zone,
  };
}

/** @param {{ db: import('knex').Knex, keyRing: import('../../platform/crypto.js').KeyRing }} deps */
export function createOrganizationsService({ db, keyRing }) {
  /** @type {((tx: Tx, orgId: string) => Promise<boolean>)[]} */
  const amountHolders = [];
  /** @type {Set<string>} tenants whose financial settings a committed transaction has locked */
  const settingsLocked = new Set();

  /**
   * An amount belongs to the organization's currency, so the currency is fixed by the first record that holds amounts,
   * and with the time zone by the first application. @param {Tx} tx @param {OrganizationRow} current @param {OrganizationPatch} patch
   */
  async function assertFinancialSettings(tx, current, patch) {
    const currency = changesCurrency(current, patch);
    if (current.financial_settings_locked_at && (currency || changesTimeZone(current, patch)))
      throw businessRule('Currency and time zone are locked once an application exists.');
    if (!currency) return;
    for (const holdsAmounts of amountHolders)
      if (await holdsAmounts(tx, current.id))
        throw businessRule('The currency is locked once a loan product or a borrower exists.');
  }

  /** @param {Tx} tx @param {string} orgId @returns {Promise<OrganizationRow>} */
  async function requireOrg(tx, orgId) {
    const row = await repo.findById(tx, orgId);
    if (!row) throw notFound('Organization');
    return row;
  }

  return {
    /**
     * Inserts the tenant, its wrapped key and audit chain head inside the caller's transaction (FR-IAM-01).
     * @param {Tx} tx @param {{ name: string, slug: string, currency: string, timeZone: string }} input
     */
    async create(tx, input) {
      const id = uuidv7();
      const key = keyRing.newTenantKey();
      await setTenant(tx, id); // the new tenant's rows pass row-level security from the first insert
      try {
        const row = await repo.insert(tx, {
          id,
          name: input.name,
          slug: input.slug,
          currency: input.currency,
          time_zone: input.timeZone,
          dek_wrapped: key.wrapped,
          dek_key_id: key.keyId,
        });
        await audit.createChain(tx, id);
        return row;
      } catch (err) {
        if (isUniqueViolation(err, 'uq_organizations_slug'))
          throw duplicate('Organization slug is already taken.');
        throw err;
      }
    },
    findById: repo.findById,
    /**
     * Locks currency and time zone on the tenant's first application. Nothing ever unlocks them, so a tenant once found
     * locked is not asked about again. The transaction that locks them may still roll back, so it does not count.
     * @param {Tx} tx @param {string} orgId
     */
    async lockFinancialSettings(tx, orgId) {
      if (settingsLocked.has(orgId)) return;
      if (!(await repo.lockFinancialSettings(tx, orgId))) settingsLocked.add(orgId);
    },
    /** The tenant's data-encryption key. @param {Tx} tx @param {string} orgId @returns {Promise<Buffer>} */
    async dataKey(tx, orgId) {
      return keyRing.unwrap(orgId, (await requireOrg(tx, orgId)).dek_wrapped);
    },
    /** Another module whose records hold amounts. @param {(tx: Tx, orgId: string) => Promise<boolean>} holdsAmounts */
    registerAmountHolder(holdsAmounts) {
      amountHolders.push(holdsAmounts);
    },
    /** The currency for a new record; it cannot change before this transaction ends. @param {Tx} tx @param {string} orgId */
    async currency(tx, orgId) {
      const row = await repo.holdById(tx, orgId);
      if (!row) throw notFound('Organization');
      return { currency: row.currency, timeZone: row.time_zone };
    },
    getCurrent() {
      return inTenantTx(db, async (tx, orgId) => toOrganizationDto(await requireOrg(tx, orgId)));
    },
    /** @param {number} version @param {OrganizationPatch} patch @param {string} actorId */
    updateCurrent(version, patch, actorId) {
      return inTenantTx(db, async (tx, orgId) => {
        const current = await repo.lockById(tx, orgId);
        if (!current) throw notFound('Organization');
        if (current.version !== version)
          throw new AppError('VERSION_MISMATCH', 'Organization was changed by someone else.');
        await assertFinancialSettings(tx, current, patch);
        const row = await repo.updateSettings(tx, orgId, {
          ...mergeSettings(current, patch),
          version: current.version + 1,
        });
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
}
/** @typedef {ReturnType<typeof createOrganizationsService>} OrganizationsService */
