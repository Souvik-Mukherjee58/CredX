// Dates as the organization reads them, wherever the browser is.
import { useTimeZone } from '../session.jsx';
import { formatDate, formatInstant } from '../lib/dates.js';

/** A moment, in the organization's time zone. @param {{ value: string }} p */
export function DateTime({ value }) {
  const timeZone = useTimeZone();
  return <time dateTime={value}>{formatInstant(value, timeZone)}</time>;
}

/** A calendar date such as a birthday, the same day in every time zone. @param {{ value: string }} p */
export function CalendarDate({ value }) {
  return <time dateTime={value}>{formatDate(value)}</time>;
}
