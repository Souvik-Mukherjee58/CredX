// documents module (FR-DOC-01, FR-DOC-02): bytes to GridFS first, then the Postgres row (ADR-0004, ADR-0005).
// GridFS metadata carries organizationId and every read checks it against the row's tenant.
import { createHash } from 'node:crypto';
import { GridFSBucket, ObjectId } from 'mongodb';
import { duplicate, notFound, validation } from '@credx/contracts/errors';
import { schemas } from '@credx/contracts';
import { uuidv7 } from '../../platform/ids.js';
import { inTenantTx, isUniqueViolation, paginate } from '../../platform/db.js';
import { requireOrgId } from '../../platform/context.js';
import { sendData, sendList } from '../../http/router.js';
import { readLimited, boundaryOf, parseMultipart, sniffContentType } from './multipart.js';
import * as audit from '../audit/index.js';

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** @param {any} r */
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

/**
 * @param {{ db: import('knex').Knex, mongo: import('mongodb').Db, borrowers: import('../borrowers/index.js').BorrowersService,
 *   applications: import('../loan-applications/index.js').LoanApplicationsService }} deps
 */
export function createDocumentsModule({ db, mongo, borrowers, applications }) {
  const bucket = new GridFSBucket(mongo, { bucketName: 'documents' });
  /** @type {((doc: any, orgId: string) => Promise<any>)[]} */
  const afterUpload = [];

  /** @param {Buffer} data @param {string} filename @param {Record<string, string>} metadata @returns {Promise<ObjectId>} */
  function store(data, filename, metadata) {
    return new Promise((resolve, reject) => {
      const up = bucket.openUploadStream(filename, { metadata });
      up.on('error', reject).on('finish', () => resolve(up.id));
      up.end(data);
    });
  }

  /** @param {string} borrowerId @param {{ fields: Record<string, string>, file: { filename: string, data: Buffer } | null }} upload @param {string} actorId */
  async function upload(borrowerId, upload, actorId) {
    const orgId = requireOrgId();
    const file = upload.file;
    if (!file || file.data.length === 0)
      throw validation('A non-empty file is required.', [{ path: 'file', message: 'required' }]);
    if (file.data.length > MAX_UPLOAD_BYTES)
      throw validation('Upload is larger than 20 MB.', [{ path: 'file', message: 'too large' }]);
    const contentType = sniffContentType(file.data, file.filename);
    if (!contentType)
      throw validation('Only PDF and CSV files are accepted.', [
        { path: 'file', message: 'unsupported type' },
      ]);
    const filename = (file.filename || 'upload').slice(0, 255);
    const { applicationId, type } = parseFields(upload.fields);
    const sha256 = createHash('sha256').update(file.data).digest('hex');
    await inTenantTx(db, async (tx) => {
      await borrowers.requireActive(tx, orgId, borrowerId);
      if (applicationId && !(await applications.belongsToBorrower(tx, orgId, applicationId, borrowerId)))
        throw notFound('Loan application');
      if (
        await tx('documents').where({ organization_id: orgId, borrower_id: borrowerId, sha256 }).first('id')
      )
        throw duplicate('This file was already uploaded for the borrower.');
    });
    const id = uuidv7();
    const storageId = await store(file.data, id, { organizationId: orgId, documentId: id, sha256 });
    try {
      const doc = await inTenantTx(db, async (tx) => {
        const [row] = await tx('documents')
          .insert({
            organization_id: orgId,
            id,
            borrower_id: borrowerId,
            application_id: applicationId,
            type,
            content_type: contentType,
            original_filename: filename,
            sha256,
            size_bytes: file.data.length,
            storage_ref: storageId.toHexString(),
            uploaded_by: actorId,
          })
          .returning('*');
        await audit.record(tx, {
          orgId,
          actorId,
          action: 'document.uploaded',
          entityType: 'document',
          entityId: id,
          after: { borrowerId, sha256, sizeBytes: file.data.length, contentType },
        });
        return row;
      });
      let current = doc;
      for (const hook of afterUpload) current = (await hook(current, orgId)) ?? current;
      return toDocumentDto(current);
    } catch (err) {
      await bucket.delete(storageId).catch(() => undefined);
      if (isUniqueViolation(err, 'uq_documents_organization_id_borrower_id_sha256'))
        throw duplicate('This file was already uploaded for the borrower.');
      throw err;
    }
  }

  /** @param {string} id */
  function get(id) {
    return inTenantTx(db, async (tx, orgId) => {
      const row = await tx('documents').where({ organization_id: orgId, id }).first();
      if (!row) throw notFound('Document');
      return row;
    });
  }

  /** Streams the bytes after checking the GridFS tenant tag. @param {string} id @param {string} actorId */
  async function content(id, actorId) {
    const row = await get(id);
    const fileId = new ObjectId(row.storage_ref);
    const [meta] = await bucket.find({ _id: fileId }).toArray();
    if (!meta || meta.metadata?.organizationId !== row.organization_id) throw notFound('Document');
    await inTenantTx(db, (tx, orgId) =>
      audit.record(tx, {
        orgId,
        actorId,
        action: 'document.content_downloaded',
        entityType: 'document',
        entityId: id,
      }),
    );
    return { row, stream: bucket.openDownloadStream(fileId) };
  }

  /** Bytes for workers (SDE-2), tenant-checked. @param {any} row @returns {Promise<Buffer>} */
  async function bytes(row) {
    const fileId = new ObjectId(row.storage_ref);
    const [meta] = await bucket.find({ _id: fileId }).toArray();
    if (!meta || meta.metadata?.organizationId !== row.organization_id) throw notFound('Document');
    return readLimited(bucket.openDownloadStream(fileId), MAX_UPLOAD_BYTES);
  }

  /** @param {string} borrowerId @param {{ limit: number, cursor?: string, sort: string }} page */
  function listForBorrower(borrowerId, page) {
    return inTenantTx(db, async (tx, orgId) => {
      await borrowers.requireActive(tx, orgId, borrowerId);
      const q = tx('documents').where({ organization_id: orgId, borrower_id: borrowerId });
      const { rows, nextCursor } = await paginate(q, { table: 'documents', ...page });
      return { data: rows.map(toDocumentDto), nextCursor };
    });
  }

  /** @type {import('../../http/router.js').RouteDef[]} */
  const routes = [
    {
      method: 'post',
      path: '/borrowers/{id}/documents',
      access: 'documents:write',
      limit: 'upload',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        await inTenantTx(db, (tx, orgId) => borrowers.requireActive(tx, orgId, req.valid.params.id));
        const body = await readLimited(req, MAX_UPLOAD_BYTES + 64 * 1024);
        const doc = await upload(
          req.valid.params.id,
          parseMultipart(body, boundaryOf(req.get('content-type'))),
          req.auth.userId,
        );
        sendData(res, doc.status === 'UPLOADED' ? 201 : 202, doc, doc.version);
      },
    },
    {
      method: 'get',
      path: '/borrowers/{id}/documents',
      access: 'documents:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, query: schemas.ListQuery },
      handler: async (req, res) => {
        const { data, nextCursor } = await listForBorrower(req.valid.params.id, req.valid.query);
        sendList(res, data, nextCursor, req.valid.query.limit);
      },
    },
    {
      method: 'get',
      path: '/documents/{id}',
      access: 'documents:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        const doc = toDocumentDto(await get(req.valid.params.id));
        sendData(res, 200, doc, doc.version);
      },
    },
    {
      method: 'get',
      path: '/documents/{id}/content',
      access: 'documents:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        const { row, stream } = await content(req.valid.params.id, req.auth.userId);
        res.setHeader('Content-Type', row.content_type);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="document-${row.id}${row.content_type === 'text/csv' ? '.csv' : '.pdf'}"`,
        );
        await new Promise((resolve, reject) => stream.on('error', reject).pipe(res).on('finish', resolve));
      },
    },
  ];

  const service = {
    get,
    bytes,
    listForBorrower,
    /** SDE-2 hook: enqueue processing after the row exists. @param {(doc: any, orgId: string) => Promise<any>} hook */
    onUploaded: (hook) => {
      afterUpload.push(hook);
    },
  };
  return { routes, service };
}
/** @typedef {ReturnType<typeof createDocumentsModule>['service']} DocumentsService */
