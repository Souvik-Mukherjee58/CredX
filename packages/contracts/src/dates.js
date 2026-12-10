// Business dates in the organization's IANA time zone (NFR-FIN-06). Instants are UTC Date objects.

/** @param {string} zone @returns {boolean} */
export function isValidTimeZone(zone) {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * The business date (YYYY-MM-DD) of an instant in a time zone.
 * Example: 2026-01-31T19:00:00Z is 2026-02-01 in Asia/Kolkata.
 * @param {Date} instant
 * @param {string} timeZone
 * @returns {string}
 */
export function businessDate(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  /** @param {string} type */
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** @param {string} value @returns {boolean} true for a real calendar date in YYYY-MM-DD form */
export function isCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
