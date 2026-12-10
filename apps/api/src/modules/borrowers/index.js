// borrowers module (FR-BOR-01 to FR-BOR-03, NFR-SEC-04): PAN and phone encrypted with the tenant key,
// exact-match search through blind indexes, masked by default, soft delete with a guard from loan-applications.
import { notFound, duplicate, forbidden, businessRule } from '@credx/contracts/errors';
import { schemas } from '@credx/contracts';
import { z } from 'zod';
import { uuidv7 } from '../../platform/ids.js';
import { inTenantTx, isUniqueViolation, paginate } from '../../platform/db.js';
import { seal, open } from '../../platform/crypto.js';
import { sendData, sendList, ifMatch, assertVersion } from '../../http/router.js';
import * as audit from '../audit/index.js';

/** @param {string} name */
const normalizeName = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** @param {any} row @param {{ pan?: string, phone?: string | null } | null} unmasked */
function toDto(row, unmasked) {
  const income = row.declared_monthly_income_minor;
  return {
    id: row.id,
    type: row.type,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    panMasked: `XXXXXX${row.pan_last4}`,
    ...(unmasked?.pan ? { pan: unmasked.pan } : {}),
    phoneMasked: row.phone_last4 ? `XXXXXXXX${row.phone_last4}` : null,
    ...(unmasked?.phone ? { phone: unmasked.phone } : {}),
    employmentType: row.employment_type,
    declaredMonthlyIncome: income === null ? null : { amountMinor: income, currency: row.currency },
    status: row.status,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** Audit snapshot without PII (ids, types and masked tails only). @param {any} dto */
const auditView = (dto) => ({
  id: dto.id,
  type: dto.type,
  employmentType: dto.employmentType,
  panMasked: dto.panMasked,
  status: dto.status,
  version: dto.version,
});

/**
 * @param {{ db: import('knex').Knex, keyRing: import('../../platform/crypto.js').KeyRing,
 *   organizations: import('../organizations/index.js').OrganizationsService }} deps
 */
export function createBorrowersModule({ db, keyRing, organizations }) {
  /** @type {((tx: import('knex').Knex.Transaction, orgId: string, borrowerId: string) => Promise<void>)[]} */
  const deletionGuards = [];

  /** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} id */
  const findActive = (tx, orgId, id) =>
    tx('borrowers').where({ organization_id: orgId, id }).whereNull('deleted_at').first();

  /** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} phone */
  async function phoneColumns(tx, orgId, phone) {
    const dek = await organizations.dataKey(tx, orgId);
    return {
      phone_enc: seal(Buffer.from(phone), dek, keyRing.masterKeyId),
      phone_bidx: keyRing.blindIndex(orgId, phone),
      phone_last4: phone.slice(-4),
    };
  }

  /** @param {any} income @param {string} currency */
  function assertCurrency(income, currency) {
    if (income && income.currency !== currency)
      throw businessRule('Income currency must be the organization currency.');
  }

  /** @param {any} input @param {string} actorId */
  function create(input, actorId) {
    return inTenantTx(db, async (tx, orgId) => {
      const { currency } = await organizations.currency(tx, orgId);
      assertCurrency(input.declaredMonthlyIncome, currency);
      const dek = await organizations.dataKey(tx, orgId);
      const row = {
        organization_id: orgId,
        id: uuidv7(),
        type: input.type,
        full_name: input.fullName,
        full_name_normalized: normalizeName(input.fullName),
        date_of_birth: input.dateOfBirth,
        pan_enc: seal(Buffer.from(input.pan), dek, keyRing.masterKeyId),
        pan_bidx: keyRing.blindIndex(orgId, input.pan),
        pan_last4: input.pan.slice(-4),
        ...(input.phone ? await phoneColumns(tx, orgId, input.phone) : {}),
        enc_key_id: keyRing.masterKeyId,
        employment_type: input.employmentType,
        declared_monthly_income_minor: input.declaredMonthlyIncome?.amountMinor ?? null,
        currency,
        created_by: actorId,
      };
      try {
        const [saved] = await tx('borrowers').insert(row).returning('*');
        const dto = toDto(saved, null);
        await audit.record(tx, {
          orgId,
          actorId,
          action: 'borrower.created',
          entityType: 'borrower',
          entityId: saved.id,
          after: auditView(dto),
        });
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
      const row = await findActive(tx, orgId, id);
      if (!row) throw notFound('Borrower');
      if (!opts.unmask) return toDto(row, null);
      if (!opts.permissions.includes('pii:read')) throw forbidden('pii:read is required to unmask.');
      const dek = await organizations.dataKey(tx, orgId);
      const pan = open(row.pan_enc, dek).toString();
      const phone = row.phone_enc ? open(row.phone_enc, dek).toString() : null;
      await audit.record(tx, {
        orgId,
        actorId: opts.actorId,
        action: 'pii.unmasked',
        entityType: 'borrower',
        entityId: id,
        after: { fields: phone ? ['pan', 'phone'] : ['pan'] },
      });
      return toDto(row, { pan, phone });
    });
  }

  /** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} id @param {number} version */
  async function lockForChange(tx, orgId, id, version) {
    const row = await tx('borrowers')
      .where({ organization_id: orgId, id })
      .whereNull('deleted_at')
      .forUpdate()
      .first();
    if (!row) throw notFound('Borrower');
    assertVersion(row.version, version);
    return row;
  }

  /** @param {string} id @param {number} version @param {any} patch @param {string} actorId */
  function update(id, version, patch, actorId) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await lockForChange(tx, orgId, id, version);
      assertCurrency(patch.declaredMonthlyIncome, row.currency);
      const changes = {
        ...(patch.fullName
          ? { full_name: patch.fullName, full_name_normalized: normalizeName(patch.fullName) }
          : {}),
        ...(patch.dateOfBirth ? { date_of_birth: patch.dateOfBirth } : {}),
        ...(patch.employmentType ? { employment_type: patch.employmentType } : {}),
        ...(patch.declaredMonthlyIncome
          ? { declared_monthly_income_minor: patch.declaredMonthlyIncome.amountMinor }
          : {}),
        ...(patch.phone ? await phoneColumns(tx, orgId, patch.phone) : {}),
        version: row.version + 1,
      };
      const [saved] = await tx('borrowers')
        .where({ organization_id: orgId, id })
        .update(changes)
        .returning('*');
      const dto = toDto(saved, null);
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
      await tx('borrowers')
        .where({ organization_id: orgId, id })
        .update({ status: 'DELETED', deleted_at: tx.fn.now(), version: row.version + 1 });
      await audit.record(tx, {
        orgId,
        actorId,
        action: 'borrower.deleted',
        entityType: 'borrower',
        entityId: id,
      });
    });
  }

  /** @param {{ limit: number, cursor?: string, sort: string, q?: string }} query */
  function list(query) {
    return inTenantTx(db, async (tx, orgId) => {
      const q = tx('borrowers').where({ organization_id: orgId }).whereNull('deleted_at');
      if (query.q)
        q.where('full_name_normalized', 'like', `${normalizeName(query.q).replace(/[\\%_]/g, '\\$&')}%`);
      const { rows, nextCursor } = await paginate(q, { table: 'borrowers', ...query });
      return { data: rows.map((r) => toDto(r, null)), nextCursor };
    });
  }

  /** Exact PAN or phone lookup through the blind index (values never in URLs). @param {{ pan?: string, phone?: string }} body */
  function search(body) {
    return inTenantTx(db, async (tx, orgId) => {
      const column = body.pan ? 'pan_bidx' : 'phone_bidx';
      const value = /** @type {string} */ (body.pan ?? body.phone);
      const rows = await tx('borrowers')
        .where({ organization_id: orgId, [column]: keyRing.blindIndex(orgId, value) })
        .whereNull('deleted_at')
        .limit(25);
      return rows.map((r) => toDto(r, null));
    });
  }

  /** Used by other modules inside their transaction. @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} id */
  async function requireActive(tx, orgId, id) {
    const row = await findActive(tx, orgId, id);
    if (!row) throw notFound('Borrower');
    return {
      id: /** @type {string} */ (row.id),
      type: /** @type {string} */ (row.type),
      currency: /** @type {string} */ (row.currency),
    };
  }

  const ListQuery = schemas.ListQuery.extend({ q: z.string().trim().min(1).max(100).optional() });
  const UnmaskQuery = z.strictObject({ unmask: z.enum(['true', 'false']).optional() });

  /** @type {import('../../http/router.js').RouteDef[]} */
  const routes = [
    {
      method: 'get',
      path: '/borrowers',
      access: 'borrowers:read',
      tenantScoped: true,
      schemas: { query: ListQuery },
      handler: async (req, res) => {
        const { data, nextCursor } = await list(req.valid.query);
        sendList(res, data, nextCursor, req.valid.query.limit);
      },
    },
    {
      method: 'post',
      path: '/borrowers/search',
      access: 'borrowers:read',
      tenantScoped: true,
      schemas: { body: schemas.BorrowerSearchRequest },
      handler: async (req, res) => sendList(res, await search(req.valid.body), null, 25),
    },
    {
      method: 'post',
      path: '/borrowers',
      access: 'borrowers:write',
      tenantScoped: true,
      schemas: { body: schemas.BorrowerCreate },
      handler: async (req, res) => {
        const b = await create(req.valid.body, req.auth.userId);
        sendData(res, 201, b, b.version);
      },
    },
    {
      method: 'get',
      path: '/borrowers/{id}',
      access: 'borrowers:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, query: UnmaskQuery },
      handler: async (req, res) => {
        const b = await get(req.valid.params.id, {
          unmask: req.valid.query.unmask === 'true',
          actorId: req.auth.userId,
          permissions: req.auth.permissions,
        });
        sendData(res, 200, b, b.version);
      },
    },
    {
      method: 'patch',
      path: '/borrowers/{id}',
      access: 'borrowers:write',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, body: schemas.BorrowerUpdate },
      handler: async (req, res) => {
        const b = await update(req.valid.params.id, ifMatch(req), req.valid.body, req.auth.userId);
        sendData(res, 200, b, b.version);
      },
    },
    {
      method: 'delete',
      path: '/borrowers/{id}',
      access: 'borrowers:write',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        await remove(req.valid.params.id, ifMatch(req), req.auth.userId);
        res.status(204).end();
      },
    },
  ];

  const service = {
    create,
    get,
    update,
    remove,
    list,
    search,
    requireActive,
    /** @param {(tx: import('knex').Knex.Transaction, orgId: string, borrowerId: string) => Promise<void>} guard */
    registerDeletionGuard: (guard) => {
      deletionGuards.push(guard);
    },
    /** @param {import('knex').Knex.Transaction} tx @param {string} orgId */
    count: async (tx, orgId) =>
      Number(
        (
          await tx('borrowers')
            .where({ organization_id: orgId })
            .whereNull('deleted_at')
            .count({ n: '*' })
            .first()
        )?.n ?? 0,
      ),
  };
  return { service, routes };
}
/** @typedef {ReturnType<typeof createBorrowersModule>['service']} BorrowersService */
