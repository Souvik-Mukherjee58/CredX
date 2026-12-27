// What any failure tells the person: a message, and for an API failure its code and the fields it names.

/** @typedef {import('@credx/contracts/errors').ErrorDetail} ErrorDetail */

/** @param {unknown} value @returns {value is ErrorDetail} */
const isDetail = (value) =>
  typeof value === 'object' && value !== null && 'path' in value && 'message' in value;

/** @param {unknown} err @returns {{ code: string, message: string, details: ErrorDetail[] }} */
export function problemOf(err) {
  if (!(err instanceof Error)) return { code: '', message: 'Something went wrong.', details: [] };
  const details = 'details' in err && Array.isArray(err.details) ? err.details.filter(isDetail) : [];
  return { code: 'code' in err ? String(err.code) : '', message: err.message, details };
}
