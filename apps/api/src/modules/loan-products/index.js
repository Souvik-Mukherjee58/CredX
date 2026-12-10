// loan-products module (FR-PRD-01): amount, tenure and rate bounds in the organization currency (NFR-FIN-05).
import { notFound, duplicate, businessRule } from '@credx/contracts/errors';
import { schemas } from '@credx/contracts';
import { parseRate, formatRate } from '@credx/contracts/finance';
import { z } from 'zod';
import { uuidv7 } from '../../platform/ids.js';
import { inTenantTx, isUniqueViolation, paginate } from '../../platform/db.js';
import { sendData, sendList, ifMatch, assertVersion } from '../../http/router.js';
import * as audit from '../audit/index.js';

/** @param {string} numeric NUMERIC(9,6) from PostgreSQL */
const rate = (numeric) => formatRate(parseRate(numeric));

/** @param {any} r */
function toDto(r) {
  /** @param {string} minor */
  const m = (minor) => ({ amountMinor: minor, currency: r.currency });
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    minAmount: m(r.min_amount_minor),
    maxAmount: m(r.max_amount_minor),
    minTenureMonths: r.min_tenure_months,
    maxTenureMonths: r.max_tenure_months,
    minAnnualRate: rate(r.min_annual_rate),
    maxAnnualRate: rate(r.max_annual_rate),
    processingFeeRate: rate(r.processing_fee_rate),
    processingFeeFlat: m(r.processing_fee_flat_minor),
    eligibleBorrowerTypes: r.eligible_borrower_types,
    status: r.status,
    version: r.version,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

/** Maps API fields to columns; money must be in the organization currency. @param {any} p @param {string} currency */
function toColumns(p, currency) {
  const money = [p.minAmount, p.maxAmount, p.processingFeeFlat].filter(Boolean);
  if (money.some((x) => x.currency !== currency))
    throw businessRule('Product amounts must be in the organization currency.');
  /** @type {Record<string, unknown>} */
  const cols = {
    name: p.name,
    description: p.description,
    min_amount_minor: p.minAmount?.amountMinor,
    max_amount_minor: p.maxAmount?.amountMinor,
    min_tenure_months: p.minTenureMonths,
    max_tenure_months: p.maxTenureMonths,
    min_annual_rate: p.minAnnualRate,
    max_annual_rate: p.maxAnnualRate,
    processing_fee_rate: p.processingFeeRate,
    processing_fee_flat_minor: p.processingFeeFlat?.amountMinor,
    eligible_borrower_types: p.eligibleBorrowerTypes,
    status: p.status,
  };
  return Object.fromEntries(Object.entries(cols).filter(([, v]) => v !== undefined));
}

/** Bounds must be ordered; the database checks again (ck_loan_products_*). @param {any} c */
function assertBounds(c) {
  const ordered =
    BigInt(c.min_amount_minor) > 0n &&
    BigInt(c.min_amount_minor) <= BigInt(c.max_amount_minor) &&
    c.min_tenure_months <= c.max_tenure_months &&
    parseRate(rate(c.min_annual_rate)) <= parseRate(rate(c.max_annual_rate));
  if (!ordered) throw businessRule('Minimum bounds must not exceed maximum bounds.');
}

/** @param {{ db: import('knex').Knex, organizations: import('../organizations/index.js').OrganizationsService }} deps */
export function createLoanProductsModule({ db, organizations }) {
  /** @param {any} input @param {string} actorId */
  function create(input, actorId) {
    return inTenantTx(db, async (tx, orgId) => {
      const { currency } = await organizations.currency(tx, orgId);
      const cols = {
        processing_fee_rate: '0.000000',
        processing_fee_flat_minor: '0',
        ...toColumns(input, currency),
      };
      assertBounds(cols);
      try {
        const [row] = await tx('loan_products')
          .insert({
            ...cols,
            organization_id: orgId,
            id: uuidv7(),
            code: input.code,
            currency,
            created_by: actorId,
          })
          .returning('*');
        await audit.record(tx, {
          orgId,
          actorId,
          action: 'product.created',
          entityType: 'loan_product',
          entityId: row.id,
          after: toDto(row),
        });
        return toDto(row);
      } catch (err) {
        if (isUniqueViolation(err, 'uq_loan_products_organization_id_code'))
          throw duplicate('A product with this code already exists.');
        throw err;
      }
    });
  }

  /** @param {string} id @param {number} version @param {any} patch @param {string} actorId */
  function update(id, version, patch, actorId) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await tx('loan_products').where({ organization_id: orgId, id }).forUpdate().first();
      if (!row) throw notFound('Loan product');
      assertVersion(row.version, version);
      const cols = toColumns(patch, row.currency);
      assertBounds({ ...row, ...cols });
      const [saved] = await tx('loan_products')
        .where({ organization_id: orgId, id })
        .update({ ...cols, version: row.version + 1 })
        .returning('*');
      await audit.record(tx, {
        orgId,
        actorId,
        action: 'product.updated',
        entityType: 'loan_product',
        entityId: id,
        before: toDto(row),
        after: toDto(saved),
      });
      return toDto(saved);
    });
  }

  /** @param {{ limit: number, cursor?: string, sort: string, status?: string }} query */
  function list(query) {
    return inTenantTx(db, async (tx, orgId) => {
      const q = tx('loan_products').where({ organization_id: orgId });
      if (query.status) q.where({ status: query.status });
      const { rows, nextCursor } = await paginate(q, { table: 'loan_products', ...query });
      return { data: rows.map(toDto), nextCursor };
    });
  }

  /** Product row for other modules, inside their transaction. @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} id */
  async function requireProduct(tx, orgId, id) {
    const row = await tx('loan_products').where({ organization_id: orgId, id }).first();
    if (!row) throw notFound('Loan product');
    return toDto(row);
  }

  const ListQuery = schemas.ListQuery.extend({ status: z.enum(['ACTIVE', 'INACTIVE']).optional() });
  /** @type {import('../../http/router.js').RouteDef[]} */
  const routes = [
    {
      method: 'get',
      path: '/loan-products',
      access: 'products:read',
      tenantScoped: true,
      schemas: { query: ListQuery },
      handler: async (req, res) => {
        const { data, nextCursor } = await list(req.valid.query);
        sendList(res, data, nextCursor, req.valid.query.limit);
      },
    },
    {
      method: 'post',
      path: '/loan-products',
      access: 'products:manage',
      tenantScoped: true,
      schemas: { body: schemas.LoanProductCreate },
      handler: async (req, res) => {
        const p = await create(req.valid.body, req.auth.userId);
        sendData(res, 201, p, p.version);
      },
    },
    {
      method: 'patch',
      path: '/loan-products/{id}',
      access: 'products:manage',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, body: schemas.LoanProductUpdate },
      handler: async (req, res) => {
        const p = await update(req.valid.params.id, ifMatch(req), req.valid.body, req.auth.userId);
        sendData(res, 200, p, p.version);
      },
    },
  ];
  return { service: { create, update, list, requireProduct }, routes };
}
/** @typedef {ReturnType<typeof createLoanProductsModule>['service']} LoanProductsService */
