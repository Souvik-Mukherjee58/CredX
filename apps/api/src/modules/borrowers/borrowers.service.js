// borrowers service (FR-BOR-01 to FR-BOR-03, NFR-SEC-04): PAN and phone encrypted with the tenant key,
// exact-match search through blind indexes, soft delete with guards registered by loan-applications.
import { notFound, duplicate, forbidden, businessRule, validation } from '@credx/contracts/errors';
import { birthDateProblem, businessDate } from '@credx/contracts/dates';
import { uuidv7 } from '../../platform/ids.js';
import { recordResponse } from '../../platform/idempotency.js';
import { inTenantTx, isUniqueViolation } from '../../platform/db.js';
import { seal, open } from '../../platform/crypto.js';
import { assertVersion } from '../../platform/concurrency.js';
import * as repo from './borrowers.repository.js';
import { toDto, auditView, normalizeName } from './borrowers.dto.js';
import * as audit from '../audit/index.js';

/** @typedef {import('knex').Knex.Transaction} Tx */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').BorrowerCreate>} BorrowerCreate */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').BorrowerUpdate>} BorrowerPatch */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').BorrowerSearchRequest>} BorrowerSearch */
/** @typedef {(tx: Tx, orgId: string, borrowerId: string) => Promise<void>} DeletionGuard */
/** @typedef {{ amountMinor: string, currency: string }} Money */

/**
 * @param {{ db: import('knex').Knex, keyRing: import('../../platform/crypto.js').KeyRing,
 *   clock: { now: () => Date }, organizations: import('../organizations/index.js').OrganizationsService }} deps
 */
export function createBorrowersService({ db, keyRing, clock, organizations }) {
  /** @type {DeletionGuard[]} */
  const deletionGuards = [];
  organizations.registerAmountHolder(repo.hasAny);

  /** @param {Tx} tx @param {string} orgId @param {{ column: 'pan' | 'phone', value: string }} field */
  async function sealedColumns(tx, orgId, field) {
    const dek = await organizations.dataKey(tx, orgId);
    return {
      [`${field.column}_enc`]: seal(Buffer.from(field.value), dek, keyRing.masterKeyId),
      [`${field.column}_bidx`]: keyRing.blindIndex(orgId, field.value),
      [`${field.column}_last4`]: field.value.slice(-4),
    };
  }

  /** @param {Money | null | undefined} income @param {string} currency */
  function assertCurrency(income, currency) {
    if (income && income.currency !== currency)
      throw businessRule('Income currency must be the organization currency.');
  }

  /** @param {string} dateOfBirth @param {string} timeZone the organization's */
  function assertBirthDate(dateOfBirth, timeZone) {
    const message = birthDateProblem(dateOfBirth, businessDate(clock.now(), timeZone));
    if (message) throw validation('Invalid date of birth.', [{ path: 'dateOfBirth', message }]);
  }

  /** @param {Tx} tx @param {string} orgId @param {string} id @param {number} version */
  async function lockForChange(tx, orgId, id, version) {
    const row = await repo.lockActive(tx, orgId, id);
    if (!row) throw notFound('Borrower');
    assertVersion(row.version, version);
    return row;
  }

  /** @param {Tx} tx @param {string} orgId @param {BorrowerCreate} input @param {string} actorId */
  async function newRow(tx, orgId, input, actorId) {
    const { currency, timeZone } = await organizations.currency(tx, orgId);
    assertBirthDate(input.dateOfBirth, timeZone);
    assertCurrency(input.declaredMonthlyIncome, currency);
    return {
      organization_id: orgId,
      id: uuidv7(),
      type: input.type,
      full_name: input.fullName,
      full_name_normalized: normalizeName(input.fullName),
      date_of_birth: input.dateOfBirth,
      ...(await sealedColumns(tx, orgId, { column: 'pan', value: input.pan })),
      ...(input.phone ? await sealedColumns(tx, orgId, { column: 'phone', value: input.phone }) : {}),
      enc_key_id: keyRing.masterKeyId,
      employment_type: input.employmentType,
      declared_monthly_income_minor: input.declaredMonthlyIncome?.amountMinor ?? null,
      currency,
      created_by: actorId,
    };
  }

  /** @param {BorrowerCreate} input @param {string} actorId */
  function create(input, actorId) {
    return inTenantTx(db, async (tx, orgId) => {
      try {
        const dto = toDto(await repo.insert(tx, await newRow(tx, orgId, input, actorId)), null);
        await audit.record(tx, {
          orgId,
          actorId,
          action: 'borrower.created',
          entityType: 'borrower',
          entityId: dto.id,
          after: auditView(dto),
        });
        await recordResponse(tx, orgId, dto);
        return dto;
      } catch (err) {
        if (isUniqueViolation(err, 'uq_borrowers_organization_id_pan_bidx'))
          throw duplicate('A borrower with this PAN already exists.');
        throw err;
      }
    });
  }

  /** @param {string} id @param {{ unmask: boolean, actorId: string, permissions: string[] }} opts */
  function get(id, opts) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await repo.findActive(tx, orgId, id);
      if (!row) throw notFound('Borrower');
      if (!opts.unmask) return toDto(row, null);
      if (!opts.permissions.includes('pii:read')) throw forbidden('pii:read is required to unmask.');
      const dek = await organizations.dataKey(tx, orgId);
      const phone = row.phone_enc ? open(row.phone_enc, dek).toString() : null;
      await audit.record(tx, {
        orgId,
        actorId: opts.actorId,
        action: 'pii.unmasked',
        entityType: 'borrower',
        entityId: id,
        after: { fields: phone ? ['pan', 'phone'] : ['pan'] },
      });
      return toDto(row, { pan: open(row.pan_enc, dek).toString(), phone });
    });
  }

  /** @param {Tx} tx @param {string} orgId @param {BorrowerPatch} patch */
  async function changedColumns(tx, orgId, patch) {
    return {
      ...(patch.fullName
        ? { full_name: patch.fullName, full_name_normalized: normalizeName(patch.fullName) }
        : {}),
      ...(patch.dateOfBirth ? { date_of_birth: patch.dateOfBirth } : {}),
      ...(patch.employmentType ? { employment_type: patch.employmentType } : {}),
      ...(patch.declaredMonthlyIncome !== undefined
        ? { declared_monthly_income_minor: patch.declaredMonthlyIncome?.amountMinor ?? null }
        : {}),
      ...(patch.phone ? await sealedColumns(tx, orgId, { column: 'phone', value: patch.phone }) : {}),
    };
  }

  /** @param {{ id: string, version: number, patch: BorrowerPatch }} change @param {string} actorId */
  function update({ id, version, patch }, actorId) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await lockForChange(tx, orgId, id, version);
      assertCurrency(patch.declaredMonthlyIncome, row.currency);
      // Only a new value is checked: a borrower saved before this rule stays editable.
      if (patch.dateOfBirth && patch.dateOfBirth !== row.date_of_birth)
        assertBirthDate(patch.dateOfBirth, (await organizations.currency(tx, orgId)).timeZone);
      const changes = { ...(await changedColumns(tx, orgId, patch)), version: row.version + 1 };
      const dto = toDto(await repo.update(tx, orgId, id, changes), null);
      await audit.record(tx, {
        orgId,
        actorId,
        action: 'borrower.updated',
        entityType: 'borrower',
        entityId: id,
        before: auditView(toDto(row, null)),
        after: auditView(dto),
      });
      return dto;
    });
  }

  /** Soft delete; a registered guard refuses while a non-terminal application exists. @param {string} id @param {number} version @param {string} actorId */
  function remove(id, version, actorId) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await lockForChange(tx, orgId, id, version);
      for (const guard of deletionGuards) await guard(tx, orgId, id);
      await repo.softDelete(tx, orgId, id, row.version + 1);
      await audit.record(tx, {
        orgId,
        actorId,
        action: 'borrower.deleted',
        entityType: 'borrower',
        entityId: id,
      });
    });
  }

  /** @param {import('../../platform/db.js').PageRequest & { q?: string }} query */
  function list(query) {
    return inTenantTx(db, async (tx, orgId) => {
      const page = await repo.list(tx, orgId, {
        ...query,
        prefix: query.q ? normalizeName(query.q) : undefined,
      });
      return { data: page.rows.map((r) => toDto(r, null)), nextCursor: page.nextCursor };
    });
  }

  /** Exact PAN or phone lookup through the blind index (values never in URLs). @param {BorrowerSearch} body */
  function search(body) {
    return inTenantTx(db, async (tx, orgId) => {
      const column = body.pan ? 'pan_bidx' : 'phone_bidx';
      const value = keyRing.blindIndex(orgId, body.pan ?? body.phone ?? '');
      return (await repo.findByBlindIndex(tx, orgId, { column, value })).map((r) => toDto(r, null));
    });
  }

  /** Used by other modules inside their transaction. @param {Tx} tx @param {string} orgId @param {string} id */
  async function requireActive(tx, orgId, id) {
    const row = await repo.findActive(tx, orgId, id);
    if (!row) throw notFound('Borrower');
    return { id: row.id, type: row.type, currency: row.currency };
  }

  /** The active borrower a new record is about to belong to: a delete waits for that record. @param {Tx} tx @param {string} orgId @param {string} id */
  async function holdActive(tx, orgId, id) {
    const row = await repo.holdActive(tx, orgId, id);
    if (!row) throw notFound('Borrower');
    return { id: row.id, type: row.type };
  }

  /** Scoring inputs of an active borrower (FR-ASM-02), inside the caller's transaction. @param {Tx} tx @param {string} orgId @param {string} id */
  async function scoringProfile(tx, orgId, id) {
    const row = await repo.findActive(tx, orgId, id);
    if (!row) throw notFound('Borrower');
    return { employmentType: row.employment_type, monthlyIncomeMinor: row.declared_monthly_income_minor };
  }

  return {
    create,
    get,
    update,
    remove,
    list,
    search,
    requireActive,
    holdActive,
    scoringProfile,
    count: repo.countActive,
    /** @param {DeletionGuard} guard */
    registerDeletionGuard: (guard) => {
      deletionGuards.push(guard);
    },
  };
}
/** @typedef {ReturnType<typeof createBorrowersService>} BorrowersService */
