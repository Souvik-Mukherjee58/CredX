// loan-products service (FR-PRD-01): amount, tenure and rate bounds in the organization currency (NFR-FIN-05).
import { notFound, duplicate, businessRule } from '@credx/contracts/errors';
import { parseRate, formatRate } from '@credx/contracts/finance';
import { uuidv7 } from '../../platform/ids.js';
import { recordResponse } from '../../platform/idempotency.js';
import { inTenantTx, isUniqueViolation } from '../../platform/db.js';
import { assertVersion } from '../../platform/concurrency.js';
import * as repo from './loan-products.repository.js';
import * as audit from '../audit/index.js';

/** @typedef {import('./loan-products.repository.js').ProductRow} ProductRow */
/** @typedef {import('@credx/contracts/responses').LoanProduct} ProductDto */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').LoanProductCreate>} ProductCreate */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').LoanProductUpdate>} ProductPatch */
/** @typedef {{ min_amount_minor: string, max_amount_minor: string, min_tenure_months: number, max_tenure_months: number, min_annual_rate: string, max_annual_rate: string }} Bounds */

/** @param {string} numeric NUMERIC(9,6) from PostgreSQL */
const rate = (numeric) => formatRate(parseRate(numeric));

/** @param {ProductRow} r @returns {ProductDto} */
export function toProductDto(r) {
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
    makerApprovalLimit: r.maker_approval_limit_minor === null ? null : m(r.maker_approval_limit_minor),
    status: r.status,
    version: r.version,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

/** Maps API fields to columns; money must be in the organization currency. @param {ProductPatch} p @param {string} currency */
function toColumns(p, currency) {
  const money = [p.minAmount, p.maxAmount, p.processingFeeFlat, p.makerApprovalLimit].filter(
    (x) => x !== undefined && x !== null,
  );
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
    maker_approval_limit_minor: p.makerApprovalLimit === null ? null : p.makerApprovalLimit?.amountMinor,
    status: p.status,
  };
  return Object.fromEntries(Object.entries(cols).filter(([, v]) => v !== undefined));
}

/** Bounds must be ordered, and a loan is of some amount; the database checks again (ck_loan_products_*). @param {Bounds} c */
function assertBounds(c) {
  if (BigInt(c.min_amount_minor) <= 0n)
    throw businessRule('The minimum amount must be above zero.', [
      { path: 'minAmount', message: 'must be above zero' },
    ]);
  const ordered =
    BigInt(c.min_amount_minor) <= BigInt(c.max_amount_minor) &&
    c.min_tenure_months <= c.max_tenure_months &&
    parseRate(rate(c.min_annual_rate)) <= parseRate(rate(c.max_annual_rate));
  if (!ordered) throw businessRule('Minimum bounds must not exceed maximum bounds.');
}

/** @param {ProductCreate} input @param {string} currency @returns {Bounds & Record<string, unknown>} */
function createColumns(input, currency) {
  return {
    processing_fee_rate: '0.000000',
    processing_fee_flat_minor: '0',
    ...toColumns(input, currency),
    min_amount_minor: input.minAmount.amountMinor,
    max_amount_minor: input.maxAmount.amountMinor,
    min_tenure_months: input.minTenureMonths,
    max_tenure_months: input.maxTenureMonths,
    min_annual_rate: input.minAnnualRate,
    max_annual_rate: input.maxAnnualRate,
  };
}

/** @param {{ db: import('knex').Knex, organizations: import('../organizations/index.js').OrganizationsService }} deps */
export function createLoanProductsService({ db, organizations }) {
  organizations.registerAmountHolder(repo.hasAny);

  /** @param {ProductCreate} input @param {string} actorId */
  function create(input, actorId) {
    return inTenantTx(db, async (tx, orgId) => {
      const { currency } = await organizations.currency(tx, orgId);
      const cols = createColumns(input, currency);
      assertBounds(cols);
      try {
        const row = await repo.insert(tx, {
          ...cols,
          organization_id: orgId,
          id: uuidv7(),
          code: input.code,
          currency,
          created_by: actorId,
        });
        const dto = toProductDto(row);
        await audit.record(tx, {
          orgId,
          actorId,
          action: 'product.created',
          entityType: 'loan_product',
          entityId: row.id,
          after: dto,
        });
        await recordResponse(tx, orgId, dto);
        return dto;
      } catch (err) {
        if (isUniqueViolation(err, 'uq_loan_products_organization_id_code'))
          throw duplicate('A product with this code already exists.');
        throw err;
      }
    });
  }

  /** @param {{ id: string, version: number, patch: ProductPatch }} change @param {string} actorId */
  function update({ id, version, patch }, actorId) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await repo.lock(tx, orgId, id);
      if (!row) throw notFound('Loan product');
      assertVersion(row.version, version);
      const cols = toColumns(patch, row.currency);
      assertBounds({ ...row, ...cols });
      const saved = await repo.update(tx, orgId, id, { ...cols, version: row.version + 1 });
      await audit.record(tx, {
        orgId,
        actorId,
        action: 'product.updated',
        entityType: 'loan_product',
        entityId: id,
        before: toProductDto(row),
        after: toProductDto(saved),
      });
      return toProductDto(saved);
    });
  }

  /** @param {import('../../platform/db.js').PageRequest & { status?: string }} query */
  function list(query) {
    return inTenantTx(db, async (tx, orgId) => {
      const page = await repo.list(tx, orgId, query);
      return { data: page.rows.map(toProductDto), nextCursor: page.nextCursor };
    });
  }

  /** Product for other modules, inside their transaction. @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} id */
  async function requireProduct(tx, orgId, id) {
    const row = await repo.find(tx, orgId, id);
    if (!row) throw notFound('Loan product');
    return toProductDto(row);
  }

  /**
   * The product share-locked until the caller's transaction ends, so its maker approval limit cannot change while it
   * is copied to an underwriting case. @param {import('knex').Knex.Transaction} tx @param {string} orgId
   * @param {string} id
   */
  async function lockProductForCopy(tx, orgId, id) {
    const row = await repo.share(tx, orgId, id);
    if (!row) throw notFound('Loan product');
    return toProductDto(row);
  }

  return { create, update, list, requireProduct, lockProductForCopy };
}
/** @typedef {ReturnType<typeof createLoanProductsService>} LoanProductsService */
