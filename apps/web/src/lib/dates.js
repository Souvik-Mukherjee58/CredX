// How dates and lengths of time are shown.

const HOUR = 3_600_000;

/** How long since a time, in whole days or hours: "3 days", "1 hour", "under an hour". @param {string} iso */
export function waitingTime(iso) {
  const hours = Math.floor((Date.now() - Date.parse(iso)) / HOUR);
  if (hours < 1) return 'under an hour';
  const [count, unit] = hours < 24 ? [hours, 'hour'] : [Math.floor(hours / 24), 'day'];
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}
