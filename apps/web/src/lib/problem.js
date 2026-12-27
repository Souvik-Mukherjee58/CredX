// What any failure tells the person: a message, and for an API failure its code and the fields it names.

/** @typedef {import('@credx/contracts/errors').ErrorDetail} ErrorDetail */

/** @param {unknown} value @returns {value is ErrorDetail} */
const isDetail = (value) =>
  typeof value === 'object' && value !== null && 'path' in value && 'message' in value;

/** @param {unknown} err @returns {{ code: string, message: string, details: ErrorDetail[] }} */
export function problemOf(err) {
  // A request this app built wrongly: its text is for a developer.
  if (!(err instanceof Error) || err.name.endsWith('ZodError'))
    return { code: '', message: 'Something went wrong.', details: [] };
  const details = 'details' in err && Array.isArray(err.details) ? err.details.filter(isDetail) : [];
  return { code: 'code' in err ? String(err.code) : '', message: err.message, details };
}

/** The same failure without the details already shown elsewhere. @param {unknown} err @param {ErrorDetail[]} shown */
export function withoutDetails(err, shown) {
  if (shown.length === 0) return err;
  const { code, message, details } = problemOf(err);
  return Object.assign(new Error(message, { cause: err }), {
    code,
    details: details.filter((d) => !shown.includes(d)),
  });
}

/** An API field path as a label: "declaredMonthlyIncome.amountMinor" is "Declared monthly income". @param {string} path */
export function fieldLabel(path) {
  const names = path.split('.').filter((p) => !/^\d+$/.test(p) && p !== 'amountMinor' && p !== 'currency');
  const text = (names.at(-1) ?? path)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll('-', ' ')
    .toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
