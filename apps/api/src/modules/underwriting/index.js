// underwriting module (FR-ASM-01, FR-UW-01 to FR-UW-05, FR-UW-07): assessment, the case queue, claim, maker decisions
// and maker-checker, on the loan-application state machine and the permission catalogue.
import { schemas } from '@credx/contracts';
import { z } from 'zod';
import { route } from '../../http/router.js';
import { sendData, sendList } from '../../http/respond.js';
import { createUnderwritingService } from './underwriting.service.js';
import { createUnderwritingQueries } from './underwriting-queries.service.js';
import { createStreamConsumer } from '../../platform/stream-consumer.js';
import { createStreamRecovery } from '../../platform/stream-recovery.js';
import { APPLICATION_TOPIC } from '../loan-applications/index.js';

/** @typedef {import('./underwriting.service.js').UnderwritingService} UnderwritingService */

/** The consumer group that opens a case for every submitted application (10 Event architecture). */
export const SUBMISSION_GROUP = 'underwriting-cases';

/**
 * The submission consumer: reads the loan-applications stream in group SUBMISSION_GROUP and opens one case per
 * submitted application. `prefix` is the relay sink's stream prefix; `recoverLost` publishes unprocessed events again after Redis
 * restarted or lost its data (the worker).
 * @param {Omit<Parameters<typeof createStreamConsumer>[0], 'stream' | 'group' | 'eventTypes' | 'handle' | 'recover'> &
 *   { service: UnderwritingService, prefix?: string, group?: string, recoverLost?: boolean }} deps
 */
export function createSubmissionConsumer(deps) {
  const { service, prefix = 'events:', group = SUBMISSION_GROUP, recoverLost = false, ...rest } = deps;
  const source = {
    stream: `${prefix}${APPLICATION_TOPIC}`,
    group,
    eventTypes: ['loan_application.submitted'],
  };
  return createStreamConsumer({
    ...rest,
    ...source,
    handle: service.onSubmitted,
    recover: recoverLost ? createStreamRecovery({ ...rest, ...source, topic: APPLICATION_TOPIC }) : undefined,
  });
}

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
  assignee: z.literal('me').optional(),
});
/** By name. The default page of 200 is what the route returned before it had pages; a cursor holds a full name. */
const AssigneeListQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(200).default(200),
  cursor: z.string().max(2000).optional(),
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
      handler: async (req, res) => {
        const { assignee, ...page } = req.valid.query;
        const request = { ...page, sort: 'createdAt', mine: assignee === 'me' };
        sendList(res, await queries.list(request, req.auth), page.limit);
      },
    }),
    route({
      method: 'get',
      path: '/underwriting/assignees',
      access: 'underwriting:assign',
      tenantScoped: true,
      schemas: { query: AssigneeListQuery },
      handler: async (req, res) =>
        sendList(res, await queries.assignees(req.valid.query), req.valid.query.limit),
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
      path: '/underwriting/cases/{id}/assign',
      access: 'underwriting:assign',
      tenantScoped: true,
      idempotent: 200,
      schemas: { ...Versioned, body: schemas.CaseAssignRequest },
      handler: async (req, res) => {
        const ref = { id: req.valid.params.id, version: req.valid.headers['if-match'] };
        sendCase(res, await service.assign({ ...ref, assigneeId: req.valid.body.assigneeId }, req.auth));
      },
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
      path: '/underwriting/cases/{id}/conditions-met',
      access: 'underwriting:decide',
      tenantScoped: true,
      idempotent: 200,
      schemas: { ...Versioned, body: schemas.ConditionsMetRequest },
      handler: async (req, res) => {
        const ref = { id: req.valid.params.id, version: req.valid.headers['if-match'] };
        sendCase(res, await service.confirmConditions({ ...ref, reason: req.valid.body.reason }, req.auth));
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
