// Dates as the organization reads them, wherever the browser is.
import { useSession } from '../session.jsx';
import { formatDate, formatInstant } from '../lib/dates.js';

/** A moment, in the organization's time zone. @param {{ value: string }} p */
export function DateTime({ value }) {
  const { session } = useSession();
  return <time dateTime={value}>{formatInstant(value, session?.organization.timeZone)}</time>;
}

/** A calendar date such as a birthday, the same day in every time zone. @param {{ value: string }} p */
export function CalendarDate({ value }) {
  return <time dateTime={value}>{formatDate(value)}</time>;
}
