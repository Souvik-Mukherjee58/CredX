// Application value shapes and pure rules (no I/O).
/** @typedef {import('./loan-applications.repository.js').ApplicationRow} ApplicationRow */
/** @typedef {import('./loan-applications.repository.js').HistoryRow} HistoryRow */
/** @typedef {import('../loan-products/index.js').ProductDto} ProductDto */
import { AppError, businessRule, validation } from '@credx/contracts/errors';
import { randomBytes } from 'node:crypto';
import { assertVersion } from '../../platform/concurrency.js';
import { nextState, allowedActions, REASON_REQUIRED } from './state-machine.js';

const REF_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** @param {Date} now */
export function referenceNo(now) {
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const tail = [...randomBytes(8)].map((b) => REF_ALPHABET[b % 32]).join('');
  return `APP-${ym}-${tail}`;
}

/** @param {ApplicationRow} r @param {string[]} permissions @returns {import('@credx/contracts/responses').LoanApplication} */
export function toApplicationDto(r, permissions) {
  return {
    id: r.id,
    referenceNo: r.reference_no,
    borrowerId: r.borrower_id,
    productId: r.product_id,
    amount: { amountMinor: r.amount_minor, currency: r.currency },
    tenureMonths: r.tenure_months,
    purpose: r.purpose,
    status: r.status,
    allowedActions: allowedActions(r.status, permissions),
    version: r.version,
    submittedAt: r.submitted_at ? r.submitted_at.toISOString() : null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

/** @param {HistoryRow} h @returns {import('@credx/contracts/responses').HistoryEntry} */
export const toHistoryDto = (h) => ({
  id: h.id,
  fromStatus: h.from_status,
  toStatus: h.to_status,
  action: h.action,
  reason: h.reason,
  actorType: h.actor_type,
  actorId: h.actor_id,
  applicationVersion: h.application_version,
  at: h.at.toISOString(),
});

/**
 * Amount and tenure within the product's bounds, a borrower type it accepts, product ACTIVE (422).
 * @param {ProductDto} product @param {{ amountMinor: string, currency: string }} amount @param {number} tenure
 * @param {ProductDto['eligibleBorrowerTypes'][number]} borrowerType
 */
export function assertWithinProduct(product, amount, tenure, borrowerType) {
  if (product.status !== 'ACTIVE') throw businessRule('The loan product is not active.');
  if (amount.currency !== product.minAmount.currency)
    throw businessRule('Amount must be in the organization currency.');
  const a = BigInt(amount.amountMinor);
  if (a < BigInt(product.minAmount.amountMinor) || a > BigInt(product.maxAmount.amountMinor))
    throw businessRule('Amount is outside the product bounds.');
  if (tenure < product.minTenureMonths || tenure > product.maxTenureMonths)
    throw businessRule('Tenure is outside the product bounds.');
  if (!product.eligibleBorrowerTypes.includes(borrowerType))
    throw businessRule('The borrower type is not eligible for this product.');
}

/**
 * Version, legality and reason checks for one transition; returns the next state.
 * @param {{ status: string, version: number }} row @param {string} action @param {number | null} version @param {{ reason?: string }} body
 */
export function checkTransition(row, action, version, body) {
  if (version !== null) assertVersion(row.version, version);
  const to = nextState(row.status, action);
  if (!to)
    throw new AppError('INVALID_STATE_TRANSITION', `Action ${action} is not allowed from ${row.status}.`);
  if (REASON_REQUIRED.includes(action) && !body.reason)
    throw validation('A reason is required.', [{ path: 'reason', message: 'Required' }]);
  return to;
}
