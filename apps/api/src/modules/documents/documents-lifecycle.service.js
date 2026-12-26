// Document lifecycle (SDE-3 hardening, task 6): bytes are checked against the row's SHA-256 on every read, and GridFS
// files that no document row points at are swept once they are old enough.
import { createHash } from 'node:crypto';
import { AppError } from '@credx/contracts/errors';
import { inOrgTx } from '../../platform/db.js';
import { readLimited } from './multipart.js';
import * as repo from './documents.repository.js';

/** @typedef {import('./documents.repository.js').DocumentRow} DocumentRow */
/** @typedef {{ uploadDate: Date, id: import('mongodb').ObjectId }} Position where a sweep stopped */
const MAX_BYTES = 20 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @param {{ db: import('knex').Knex, storage: import('./documents.storage.js').DocumentStorage,
 *   logger?: import('pino').Logger }} deps
 */
export function createDocumentLifecycle({ db, storage, logger }) {
  /**
   * The stored bytes, after checking them against the row's SHA-256: bytes that changed in storage are never served
   * (task 6). @param {DocumentRow} row @returns {Promise<Buffer>}
   */
  async function verifiedBytes(row) {
    /** @param {string} cause */
    const refuse = (cause) => {
      logger?.error({ code: cause }, 'document failed its integrity check');
      return new AppError('INTERNAL_ERROR', 'The document could not be read.');
    };
    const stream = await storage.open(row);
    // GridFS reports missing or resized chunks as stream errors: also an integrity failure, never a partial file.
    const data = await readLimited(stream, MAX_BYTES).catch(() => {
      throw refuse('DOCUMENT_UNREADABLE');
    });
    if (createHash('sha256').update(data).digest('hex') !== row.sha256) throw refuse('DOCUMENT_INTEGRITY');
    return data;
  }

  /**
   * True when a GridFS file belongs to a document row: its tenant has a row with this id that points at this file.
   * @param {import('mongodb').GridFSFile} file
   */
  async function isReferenced(file) {
    const { organizationId, documentId } = file.metadata ?? {};
    // Metadata that names no valid tenant and document cannot belong to any row: an orphan, not an error that would stop
    // every later sweep at the same file (review round 2, finding 9).
    if (!UUID.test(String(organizationId)) || !UUID.test(String(documentId))) return false;
    // A failed lookup is not "not referenced": it stops the sweep, so a database problem never deletes stored bytes
    // (review round 1, finding 5).
    const row = await inOrgTx(db, organizationId, (tx) => repo.find(tx, organizationId, documentId));
    return row?.storage_ref === file._id.toHexString();
  }
  /**
   * Deletes GridFS files that no document row points at, once older than minAgeMs (an upload writes GridFS before
   * Postgres and removes the file if its row fails; only a crash in between leaves an orphan, and no upload is still
   * running after minAgeMs). One call checks at most batch x maxBatches files from `after` on and returns where it
   * stopped (null once it reached the newest old-enough file), so the next call resumes there and every file is
   * reached in turn however many are kept. Safe on several workers: a file another sweep deleted is skipped.
   * @param {{ now: Date, minAgeMs: number, batch?: number, maxBatches?: number, after?: Position | null }} opts
   * @returns {Promise<{ deleted: number, checked: number, after: Position | null }>}
   */
  async function sweepOrphans({ now, minAgeMs, batch = 200, maxBatches = 50, after = null }) {
    const before = new Date(now.getTime() - minAgeMs);
    let deleted = 0;
    let checked = 0;
    let position = after;
    for (let i = 0; i < maxBatches; i += 1) {
      const files = await storage.filesBefore(before, position, batch);
      checked += files.length;
      for (const file of files)
        if (!(await isReferenced(file)) && (await storage.removeIfPresent(file._id))) deleted += 1;
      if (files.length < batch) return { deleted, checked, after: null };
      const last = files[files.length - 1];
      position = { uploadDate: last.uploadDate, id: last._id };
    }
    return { deleted, checked, after: position };
  }

  return { verifiedBytes, sweepOrphans };
}
