// How dates and lengths of time are shown.

const HOUR = 3_600_000;
/** The zone an organization has unless it chose another (contracts). */
export const DEFAULT_ZONE = 'Asia/Kolkata';

/** @type {Intl.DateTimeFormatOptions} */
const DAY = { day: 'numeric', month: 'short', year: 'numeric' };

/** A moment in a time zone: "1 Feb 2026, 12:15 am". @param {string} iso @param {string} [timeZone] */
export const formatInstant = (iso, timeZone = DEFAULT_ZONE) =>
  new Intl.DateTimeFormat('en-IN', { ...DAY, hour: 'numeric', minute: '2-digit', timeZone }).format(
    new Date(iso),
  );

/** A calendar date, which has no time zone: "1 Jan 1990". @param {string} date YYYY-MM-DD */
export const formatDate = (date) =>
  new Intl.DateTimeFormat('en-IN', { ...DAY, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** How long since a time, in whole days or hours: "3 days", "1 hour", "under an hour". @param {string} iso */
export function waitingTime(iso) {
  const hours = Math.floor((Date.now() - Date.parse(iso)) / HOUR);
  if (hours < 1) return 'under an hour';
  const [count, unit] = hours < 24 ? [hours, 'hour'] : [Math.floor(hours / 24), 'day'];
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}
