// Borrower response and audit shapes. PAN and phone are masked unless the caller unmasked them (NFR-SEC-04).

/** @typedef {import('./borrowers.repository.js').BorrowerRow} BorrowerRow */
/** @typedef {import('@credx/contracts/responses').Borrower} BorrowerDto */
/** @typedef {{ pan: string, phone: string | null }} Unmasked */

/** @param {string} name */
export const normalizeName = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** @param {BorrowerRow} row @param {Unmasked | null} unmasked @returns {BorrowerDto} */
export function toDto(row, unmasked) {
  const income = row.declared_monthly_income_minor;
  return {
    id: row.id,
    type: row.type,
    fullName: row.full_name,
    dateOfBirth: row.date_of_birth,
    panMasked: `XXXXXX${row.pan_last4}`,
    ...(unmasked ? { pan: unmasked.pan } : {}),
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

/** Audit snapshot without PII (ids, types and masked tails only). @param {BorrowerDto} dto */
export const auditView = (dto) => ({
  id: dto.id,
  type: dto.type,
  employmentType: dto.employmentType,
  panMasked: dto.panMasked,
  status: dto.status,
  version: dto.version,
});
