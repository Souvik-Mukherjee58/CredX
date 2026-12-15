// FR-DOC-02 document status machine (QR1-F-06): exactly the 06 transitions, nothing else, terminals are final.
import {
  DOCUMENT_STATUSES,
  DOCUMENT_TERMINAL,
  nextDocumentStatus,
  documentTransitions,
} from '../../src/modules/documents/document-status.js';

const EXPECTED = [
  'UPLOADED enqueue QUEUED',
  'QUEUED claim PROCESSING',
  'QUEUED consent_revoked REJECTED',
  'PROCESSING reclaim PROCESSING',
  'PROCESSING succeed PROCESSED',
  'PROCESSING reject REJECTED',
  'PROCESSING exhaust FAILED',
  'FAILED reprocess QUEUED',
];
const ACTIONS = [...new Set(documentTransitions().map((t) => t.action)), 'delete', 'upload'];

describe('FR-DOC-02 document status machine', () => {
  it('has exactly the transitions of 06 Domain model', () => {
    expect(documentTransitions().map((t) => `${t.from} ${t.action} ${t.to}`)).toEqual(EXPECTED);
  });

  it('refuses every other (status, action) pair, including any move back to UPLOADED', () => {
    for (const from of [...DOCUMENT_STATUSES, 'UNKNOWN'])
      for (const action of ACTIONS) {
        const listed = EXPECTED.find((e) => e.startsWith(`${from} ${action} `));
        expect(nextDocumentStatus(from, action)).toBe(listed ? listed.split(' ')[2] : null);
        expect(nextDocumentStatus(from, action)).not.toBe('UPLOADED');
      }
  });

  it('status lists are exactly those of 06 Domain model', () => {
    expect(DOCUMENT_STATUSES).toEqual([
      'UPLOADED',
      'QUEUED',
      'PROCESSING',
      'PROCESSED',
      'FAILED',
      'REJECTED',
    ]);
    expect(DOCUMENT_TERMINAL).toEqual(['PROCESSED', 'REJECTED']);
  });

  it('terminal statuses have no way out', () => {
    for (const s of DOCUMENT_TERMINAL) for (const a of ACTIONS) expect(nextDocumentStatus(s, a)).toBeNull();
  });
});
