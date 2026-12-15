// Document processing status machine, copied from 06 Domain model (FR-DOC-02). Pure: no I/O.
// Statuses move forward only; any (status, action) pair not listed is refused (409 INVALID_STATE_TRANSITION).

export const DOCUMENT_STATUSES = Object.freeze([
  'UPLOADED',
  'QUEUED',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
  'REJECTED',
]);
export const DOCUMENT_TERMINAL = Object.freeze(['PROCESSED', 'REJECTED']);

/** @type {Record<string, Record<string, string>>} status -> action -> next status */
const TRANSITIONS = {
  UPLOADED: { enqueue: 'QUEUED' },
  QUEUED: { claim: 'PROCESSING', consent_revoked: 'REJECTED' },
  PROCESSING: { reclaim: 'PROCESSING', succeed: 'PROCESSED', reject: 'REJECTED', exhaust: 'FAILED' },
  FAILED: { reprocess: 'QUEUED' },
};

/** @param {string} from @param {string} action @returns {string | null} */
export function nextDocumentStatus(from, action) {
  return TRANSITIONS[from]?.[action] ?? null;
}

/** Every (from, action, to) triple, for tests and documentation. */
export function documentTransitions() {
  return Object.entries(TRANSITIONS).flatMap(([from, actions]) =>
    Object.entries(actions).map(([action, to]) => ({ from, action, to })),
  );
}
