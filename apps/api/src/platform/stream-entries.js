// The entries of a Redis Stream as the relay writes them: their shape, and the event envelope inside.
import { z } from 'zod';

const Envelope = z.object({
  eventId: z.uuid(),
  eventType: z.string().min(1).max(200),
  schemaVersion: z.int().min(1),
  occurredAt: z.string(),
  organizationId: z.uuid(),
  aggregateType: z.string().min(1),
  aggregateId: z.uuid(),
  correlationId: z.string().nullable(),
  causationId: z.string().nullable(),
  producer: z.string(),
  payload: z.unknown(),
});

/** @typedef {import('./outbox.js').Envelope} Envelope */
/** @typedef {[id: string, fields: string[]]} StreamEntry */

/** The envelope of an entry, or null when it is not one. @param {string[]} fields @returns {Envelope | null} */
export function envelopeOfEntry(fields) {
  const at = fields.indexOf('envelope');
  if (at === -1 || at % 2 !== 0) return null;
  try {
    const parsed = Envelope.safeParse(JSON.parse(fields[at + 1]));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** @param {unknown} e @returns {e is StreamEntry} */
const isEntry = (e) =>
  Array.isArray(e) &&
  typeof e[0] === 'string' &&
  Array.isArray(e[1]) &&
  e[1].every((f) => typeof f === 'string');

/** The entries of an XREADGROUP or XAUTOCLAIM reply (deleted entries come back without fields and are skipped). @param {unknown} list */
export const entriesOf = (list) => (Array.isArray(list) ? list.filter(isEntry) : []);
