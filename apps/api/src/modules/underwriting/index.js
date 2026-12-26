// underwriting module (FR-ASM-01, FR-UW-01 to FR-UW-05, FR-UW-07): assessment, the case queue, claim, maker decisions
// and maker-checker, on the loan-application state machine and the permission catalogue.
import { schemas } from '@credx/contracts';
import { z } from 'zod';
import { route } from '../../http/router.js';
import { sendData, sendList } from '../../http/respond.js';
import { createUnderwritingService } from './underwriting.service.js';
import { createUnderwritingQueries } from './underwriting-queries.service.js';

/** @typedef {import('./underwriting.service.js').UnderwritingService} UnderwritingService */

const StatusList = z
  .string()
  .regex(/^[A-Z_]+(,[A-Z_]+)*$/)
  .refine((v) => v.split(',').every((s) => schemas.CaseStatus.safeParse(s).success), 'unknown status')
  .transform((v) => v.split(','));
/** The queue is oldest first (FIFO). */
const CaseListQuery = z.strictObject({
  limit: schemas.ListQuery.shape.limit,
  cursor: z.string().max(200).optional(),
  status: StatusList.optional(),
});
const Versioned = { params: schemas.IdParams, headers: schemas.IfMatchHeaders };

/** @param {Parameters<typeof createUnderwritingService>[0]} deps */
export function createUnderwritingModule(deps) {
  const service = createUnderwritingService(deps);
  const queries = createUnderwritingQueries(deps);
  /** @param {{ id: string, version: number }} dto @param {import('express').Response} res */
  const sendCase = (res, dto) => sendData(res, 200, dto, dto.version);

  const routes = [
    route({
      method: 'post',
      path: '/loan-applications/{id}/assessment',
      access: 'assessments:run',
      tenantScoped: true,
      idempotent: 201,
      schemas: { ...Versioned, body: schemas.ScoreRequest },
      handler: async (req, res) => {
        const request = {
          id: req.valid.params.id,
          version: req.valid.headers['if-match'],
          body: req.valid.body,
        };
        sendData(res, 201, await service.assess(request, req.auth));
      },
    }),
    route({
      method: 'get',
      path: '/underwriting/cases',
      access: 'underwriting:read',
      tenantScoped: true,
      schemas: { query: CaseListQuery },
      handler: async (req, res) =>
        sendList(
          res,
          await queries.list({ ...req.valid.query, sort: 'createdAt' }, req.auth),
          req.valid.query.limit,
        ),
    }),
    route({
      method: 'get',
      path: '/underwriting/cases/{id}',
      access: 'underwriting:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        const detail = await queries.get(req.valid.params.id, req.auth);
        sendData(res, 200, detail, detail.case.version);
      },
    }),
    route({
      method: 'post',
      path: '/underwriting/cases/{id}/claim',
      access: 'underwriting:claim',
      tenantScoped: true,
      idempotent: 200,
      schemas: Versioned,
      handler: async (req, res) =>
        sendCase(
          res,
          await service.claim({ id: req.valid.params.id, version: req.valid.headers['if-match'] }, req.auth),
        ),
    }),
    route({
      method: 'post',
      path: '/underwriting/cases/{id}/decisions',
      access: 'underwriting:decide',
      tenantScoped: true,
      idempotent: 200,
      schemas: { ...Versioned, body: schemas.UnderwritingDecisionRequest },
      handler: async (req, res) => {
        const request = {
          id: req.valid.params.id,
          version: req.valid.headers['if-match'],
          body: req.valid.body,
        };
        sendCase(res, await service.decide(request, req.auth));
      },
    }),
    route({
      method: 'post',
      path: '/underwriting/cases/{id}/checker-approve',
      access: 'underwriting:approve-as-checker',
      tenantScoped: true,
      idempotent: 200,
      schemas: { ...Versioned, body: schemas.CheckerApproveRequest },
      handler: async (req, res) => {
        const ref = { id: req.valid.params.id, version: req.valid.headers['if-match'] };
        sendCase(res, await service.check({ ...ref, approve: true, ...req.valid.body }, req.auth));
      },
    }),
    route({
      method: 'post',
      path: '/underwriting/cases/{id}/checker-return',
      access: 'underwriting:return',
      tenantScoped: true,
      idempotent: 200,
      schemas: { ...Versioned, body: schemas.CheckerReturnRequest },
      handler: async (req, res) => {
        const ref = { id: req.valid.params.id, version: req.valid.headers['if-match'] };
        sendCase(res, await service.check({ ...ref, approve: false, ...req.valid.body }, req.auth));
      },
    }),
  ];
  return { routes, service };
}
