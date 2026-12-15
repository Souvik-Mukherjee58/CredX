// audit module (leaf): every module calls audit.record(tx, event) inside its own transaction (NFR-FIN-07, FR-AUD-01).
export { record, createChain, verifyChain, eventsFor } from './audit.service.js';
/** @typedef {import('./audit.service.js').AuditEvent} AuditEvent */
