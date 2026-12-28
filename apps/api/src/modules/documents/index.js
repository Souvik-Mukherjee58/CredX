// documents module (FR-DOC-01, FR-DOC-02): routes over the documents service.
import { once } from 'node:events';
import { schemas } from '@credx/contracts';
import { AppError, validation } from '@credx/contracts/errors';
import { z } from 'zod';
import { route } from '../../http/router.js';
import { sendData, sendList } from '../../http/respond.js';
import { readLimited, boundaryOf, parseMultipart } from './multipart.js';
import { createDocumentsService, toDocumentDto, MAX_UPLOAD_BYTES } from './documents.service.js';
import { createScanPool } from './pdf-scan.pool.js';

export { assertNoHeapFlag, assertScanHeapLimit, ScanLimitError } from './pdf-scan.limits.js';

export { toDocumentDto, MAX_UPLOAD_BYTES };
/** @typedef {import('./documents.service.js').DocumentsService} DocumentsService */

const MultipartHeaders = z.object({
  'content-type': z.string().regex(/^multipart\/form-data;/i, 'must be multipart/form-data'),
});

/**
 * @param {Omit<Parameters<typeof createDocumentsService>[0], 'scanner'> & { config: import('../../config/index.js').Config,
 *   logger?: import('pino').Logger }} deps
 */
export function createDocumentsModule(deps) {
  const { config } = deps;
  const scanner = createScanPool({
    timeoutMs: config.PDF_SCAN_TIMEOUT_MS,
    memoryMb: config.PDF_SCAN_MEMORY_MB,
    maxConcurrent: config.PDF_SCAN_CONCURRENCY,
    maxQueued: config.PDF_SCAN_QUEUE,
  });
  const service = createDocumentsService({ ...deps, scanner });
  // Bodies being read now, at most UPLOAD_CONCURRENCY. After reading, a body waits for the scan pool (2 running, 16
  // queued, beyond that 503), so the buffered uploads stay bounded by both limits together.
  let reading = 0;
  // Documents being sent now, at most DOWNLOAD_CONCURRENCY, each counted until its connection is done with it.
  let downloading = 0;
  const routes = [
    route({
      method: 'post',
      path: '/borrowers/{id}/documents',
      access: 'documents:write',
      limit: 'upload',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        // A foreign borrower is 404 before anything about the body is checked (multi-tenancy rule).
        await service.requireBorrower(req.valid.params.id);
        const headers = MultipartHeaders.parse(req.headers);
        if (reading >= config.UPLOAD_CONCURRENCY)
          throw new AppError('SERVICE_UNAVAILABLE', 'Too many uploads are in progress; retry shortly.');
        reading += 1;
        /** @type {Buffer} */
        let body;
        try {
          body = await readLimited(req, MAX_UPLOAD_BYTES + 64 * 1024).catch((err) => {
            if (err instanceof AppError) throw err;
            // The client went away: no failure of the server, which the error handler would take it for.
            throw validation('The upload was cut off.', [{ path: 'file', message: 'incomplete' }]);
          });
        } finally {
          reading -= 1;
        }
        const upload = parseMultipart(body, boundaryOf(headers['content-type']));
        const doc = await service.upload(req.valid.params.id, upload, req.auth.userId);
        sendData(res, doc.status === 'UPLOADED' ? 201 : 202, doc, doc.version);
      },
    }),
    route({
      method: 'get',
      path: '/borrowers/{id}/documents',
      access: 'documents:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, query: schemas.ListQuery },
      handler: async (req, res) =>
        sendList(
          res,
          await service.listForBorrower(req.valid.params.id, req.valid.query),
          req.valid.query.limit,
        ),
    }),
    route({
      method: 'get',
      path: '/documents/{id}',
      access: 'documents:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        const doc = toDocumentDto(await service.get(req.valid.params.id));
        sendData(res, 200, doc, doc.version);
      },
    }),
    route({
      method: 'get',
      path: '/documents/{id}/content',
      access: 'documents:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        if (downloading >= config.DOWNLOAD_CONCURRENCY)
          throw new AppError('SERVICE_UNAVAILABLE', 'Too many downloads are in progress; retry shortly.');
        downloading += 1;
        try {
          const { row, data } = await service.content(req.valid.params.id, req.auth.userId);
          if (res.destroyed) return; // the reader left meanwhile, and `close` will not come again
          const ext = row.content_type === 'text/csv' ? '.csv' : '.pdf';
          res.setHeader('Content-Type', row.content_type);
          res.setHeader('Content-Disposition', `attachment; filename="document-${row.id}${ext}"`);
          res.setTimeout(config.DOWNLOAD_STALL_TIMEOUT_MS, () => res.destroy());
          res.send(data);
          await once(res, 'close');
        } finally {
          downloading -= 1;
        }
      },
    }),
  ];
  // Transfers under way and the scan pool's state, for readiness checks and tests that wait on them.
  const activity = { reading: () => reading, downloading: () => downloading, scans: () => scanner.stats() };
  return { routes, service, activity };
}
