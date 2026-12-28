// documents service (FR-DOC-01, FR-DOC-02): bytes to GridFS first, then the Postgres row (ADR-0004, ADR-0005).
import { createHash } from 'node:crypto';
import { AppError, duplicate, notFound, validation } from '@credx/contracts/errors';
import { schemas } from '@credx/contracts';
import { uuidv7 } from '../../platform/ids.js';
import { inTenantTx, isUniqueViolation } from '../../platform/db.js';
import { requireOrgId } from '../../platform/context.js';
import { sniffContentType } from './multipart.js';
import { MAX_PAGES } from './pdf-scan.js';
import { createDocumentStorage } from './documents.storage.js';
import { createDocumentLifecycle } from './documents-lifecycle.service.js';
import * as repo from './documents.repository.js';
import * as audit from '../audit/index.js';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** @typedef {import('./documents.repository.js').DocumentRow} DocumentRow */
/** @typedef {(doc: DocumentRow, orgId: string) => Promise<DocumentRow | void>} UploadHook */
/** @typedef {{ fields: Record<string, string>, file: { filename: string, data: Buffer } | null }} Upload */

/** @param {DocumentRow} r @returns {import('@credx/contracts/responses').StoredDocument} */
export const toDocumentDto = (r) => ({
  id: r.id,
  borrowerId: r.borrower_id,
  applicationId: r.application_id,
  type: r.type,
  status: r.status,
  contentType: r.content_type,
  originalFilename: r.original_filename,
  sha256: r.sha256,
  sizeBytes: Number(r.size_bytes),
  failureReason: r.failure_reason,
  version: r.version,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

/** @param {Record<string, string>} fields */
function parseFields(fields) {
  const parsed = schemas.Uuid.optional().safeParse(fields.applicationId || undefined);
  const type = schemas.DocumentType.optional().safeParse(fields.typeHint || undefined);
  if (!parsed.success || !type.success)
    throw validation('Invalid upload fields.', [
      { path: parsed.success ? 'typeHint' : 'applicationId', message: 'invalid' },
    ]);
  return { applicationId: parsed.data ?? null, type: type.data ?? 'UNCLASSIFIED' };
}

/** Detail message per refusal of the PDF check. */
const REFUSAL_MESSAGE = {
  malformed: 'damaged or not a standard PDF',
  incomplete: 'incomplete PDF',
  'not allowed': 'content that is not accepted',
  'too large': 'compressed content too large',
  unreadable: 'compressed content unreadable',
  'unsupported compression': 'compressed content unsupported compression',
  'too many streams': 'compressed content too many streams',
  ambiguous: 'ambiguous structure',
  encrypted: 'encrypted PDFs are not accepted',
  'timed out': 'scan timed out',
  'too complex': 'too complex to check',
};

/** @param {Upload['file']} file @returns {{ filename: string, data: Buffer, contentType: string }} */
function checkFile(file) {
  if (!file || file.data.length === 0)
    throw validation('A non-empty file is required.', [{ path: 'file', message: 'required' }]);
  if (file.data.length > MAX_UPLOAD_BYTES)
    throw validation('Upload is larger than 20 MB.', [{ path: 'file', message: 'too large' }]);
  const contentType = sniffContentType(file.data, file.filename);
  if (!contentType)
    throw validation('Only PDF and CSV files are accepted.', [{ path: 'file', message: 'unsupported type' }]);
  return { filename: (file.filename || 'upload').slice(0, 255), data: file.data, contentType };
}

/**
 * Active content and the page limit (11 Security architecture rule 3; data-processing "Limits").
 * @param {import('./pdf-scan.js').ScanResult} scan
 */
function assertSafePdf(scan) {
  if (scan.activeContent.length > 0)
    throw validation('PDFs with JavaScript, embedded files or launch actions are not accepted.', [
      { path: 'file', message: `active content: ${scan.activeContent.join(', ')}` },
    ]);
  if (scan.refused)
    throw validation('The PDF could not be checked for active content.', [
      { path: 'file', message: REFUSAL_MESSAGE[scan.refused] + (scan.detail && `: ${scan.detail}`) },
    ]);
  if (scan.pages > MAX_PAGES)
    throw validation(`PDFs may have at most ${MAX_PAGES} pages.`, [
      { path: 'file', message: 'too many pages' },
    ]);
}

/**
 * @param {{ db: import('knex').Knex, mongo: import('mongodb').Db, borrowers: import('../borrowers/index.js').BorrowersService,
 *   applications: import('../loan-applications/index.js').LoanApplicationsService,
 *   scanner: import('./pdf-scan.pool.js').ScanPool, logger?: import('pino').Logger }} deps
 */
export function createDocumentsService({ db, mongo, borrowers, applications, scanner, logger }) {
  const storage = createDocumentStorage(mongo);

  const lifecycle = createDocumentLifecycle({ db, storage, logger });
  const verifiedBytes = lifecycle.verifiedBytes;
  /** @type {UploadHook[]} */
  const afterUpload = [];

  /** @param {string} orgId @param {{ borrowerId: string, applicationId: string | null, sha256: string }} target */
  function assertTarget(orgId, target) {
    return inTenantTx(db, async (tx) => {
      await borrowers.requireActive(tx, orgId, target.borrowerId);
      if (
        target.applicationId &&
        !(await applications.belongsToBorrower(tx, orgId, {
          id: target.applicationId,
          borrowerId: target.borrowerId,
        }))
      )
        throw notFound('Loan application');
      if (await repo.findBySha(tx, orgId, target))
        throw duplicate('This file was already uploaded for the borrower.');
    });
  }

  /** @param {string} borrowerId @param {Upload} upload @param {string} actorId */
  async function uploadDocument(borrowerId, upload, actorId) {
    const orgId = requireOrgId();
    const file = checkFile(upload.file);
    // The scan runs on a worker thread with time and memory limits, never on the event loop.
    if (file.contentType === 'application/pdf') assertSafePdf(await scanner.scan(file.data));
    const { applicationId, type } = parseFields(upload.fields);
    const sha256 = createHash('sha256').update(file.data).digest('hex');
    await assertTarget(orgId, { borrowerId, applicationId, sha256 });
    const id = uuidv7();
    const storageId = await storage.store(file.data, id, { organizationId: orgId, documentId: id, sha256 });
    const row = await inTenantTx(db, async (tx) => {
      await borrowers.holdActive(tx, orgId, borrowerId);
      const saved = await repo.insert(tx, {
        organization_id: orgId,
        id,
        borrower_id: borrowerId,
        application_id: applicationId,
        type,
        content_type: file.contentType,
        original_filename: file.filename,
        sha256,
        size_bytes: file.data.length,
        storage_ref: storageId.toHexString(),
        uploaded_by: actorId,
      });
      const after = { borrowerId, sha256, sizeBytes: file.data.length, contentType: file.contentType };
      await audit.record(tx, {
        orgId,
        actorId,
        action: 'document.uploaded',
        entityType: 'document',
        entityId: id,
        after,
      });
      return saved;
    }).catch(async (err) => {
      const known = isUniqueViolation(err, 'uq_documents_organization_id_borrower_id_sha256');
      // After any other failure the row may have been committed; the sweep removes the file if it was not.
      if (!known && !(err instanceof AppError)) throw err;
      await storage.remove(storageId);
      throw known ? duplicate('This file was already uploaded for the borrower.') : err;
    });
    let current = row;
    for (const hook of afterUpload) current = (await hook(current, orgId)) ?? current;
    return toDocumentDto(current);
  }

  /** @param {string} id */
  function get(id) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await repo.find(tx, orgId, id);
      if (!row) throw notFound('Document');
      return row;
    });
  }

  /** The bytes, checked against the GridFS tenant tag and the SHA-256. @param {string} id @param {string} actorId */
  async function content(id, actorId) {
    const row = await get(id);
    const data = await verifiedBytes(row);
    await inTenantTx(db, (tx, orgId) =>
      audit.record(tx, {
        orgId,
        actorId,
        action: 'document.content_downloaded',
        entityType: 'document',
        entityId: id,
      }),
    );
    return { row, data };
  }

  /** @param {string} borrowerId @param {import('../../platform/db.js').PageRequest} page */
  function listForBorrower(borrowerId, page) {
    return inTenantTx(db, async (tx, orgId) => {
      await borrowers.requireActive(tx, orgId, borrowerId);
      const result = await repo.listForBorrower(tx, orgId, borrowerId, page);
      return { data: result.rows.map(toDocumentDto), nextCursor: result.nextCursor };
    });
  }

  return {
    upload: uploadDocument,
    get,
    content,
    listForBorrower,
    /** Bytes for workers (SDE-2), tenant- and SHA-256-checked. @param {DocumentRow} row @returns {Promise<Buffer>} */
    bytes: verifiedBytes,
    sweepOrphans: lifecycle.sweepOrphans,
    /** @param {string} borrowerId */
    requireBorrower: (borrowerId) =>
      inTenantTx(db, (tx, orgId) => borrowers.requireActive(tx, orgId, borrowerId)),
    /** SDE-2 hook: enqueue processing after the row exists. @param {UploadHook} hook */
    onUploaded: (hook) => {
      afterUpload.push(hook);
    },
  };
}
/** @typedef {ReturnType<typeof createDocumentsService>} DocumentsService */
