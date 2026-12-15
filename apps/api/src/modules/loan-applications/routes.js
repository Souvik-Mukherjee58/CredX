// HTTP routes of the loan-applications module.
import { schemas } from '@credx/contracts';
import { z } from 'zod';
import { route } from '../../http/router.js';
import { sendData, sendList } from '../../http/respond.js';
import { USER_ACTIONS } from './state-machine.js';

const StatusList = z
  .string()
  .regex(/^[A-Z_]+(,[A-Z_]+)*$/)
  .refine((v) => v.split(',').every((s) => schemas.ApplicationStatus.safeParse(s).success), 'unknown status')
  .transform((v) => v.split(','));
const ListQuery = schemas.ListQuery.extend({
  status: StatusList.optional(),
  borrowerId: schemas.Uuid.optional(),
  productId: schemas.Uuid.optional(),
});
const HistoryQuery = z.strictObject({
  limit: schemas.ListQuery.shape.limit,
  cursor: z.string().max(200).optional(),
});
const Versioned = { params: schemas.IdParams, headers: schemas.IfMatchHeaders };

/** @param {import('./loan-applications.service.js').LoanApplicationsService} s */
export function applicationRoutes(s) {
  /** @param {string} verb */
  const actionRoute = (verb) =>
    route({
      method: 'post',
      path: `/loan-applications/{id}/actions/${verb}`,
      access: 'applications:submit',
      tenantScoped: true,
      idempotent: 200,
      schemas: { ...Versioned, body: schemas.StateActionRequest },
      handler: async (req, res) => {
        const request = {
          id: req.valid.params.id,
          action: verb,
          version: req.valid.headers['if-match'],
          reason: req.valid.body.reason,
        };
        const dto = await s.act(request, req.auth);
        sendData(res, 200, dto, dto.version);
      },
    });

  return [
    route({
      method: 'get',
      path: '/loan-applications',
      access: 'applications:read',
      tenantScoped: true,
      schemas: { query: ListQuery },
      handler: async (req, res) =>
        sendList(res, await s.list(req.valid.query, req.auth.permissions), req.valid.query.limit),
    }),
    route({
      method: 'post',
      path: '/loan-applications',
      access: 'applications:write',
      tenantScoped: true,
      idempotent: 201,
      schemas: { body: schemas.LoanApplicationCreate },
      handler: async (req, res) => {
        const a = await s.create(req.valid.body, req.auth);
        sendData(res, 201, a, a.version);
      },
    }),
    route({
      method: 'get',
      path: '/loan-applications/{id}',
      access: 'applications:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        const a = await s.get(req.valid.params.id, req.auth.permissions);
        sendData(res, 200, a, a.version);
      },
    }),
    route({
      method: 'patch',
      path: '/loan-applications/{id}',
      access: 'applications:write',
      tenantScoped: true,
      schemas: { ...Versioned, body: schemas.LoanApplicationUpdate },
      handler: async (req, res) => {
        const change = {
          id: req.valid.params.id,
          version: req.valid.headers['if-match'],
          patch: req.valid.body,
        };
        const a = await s.update(change, req.auth);
        sendData(res, 200, a, a.version);
      },
    }),
    ...USER_ACTIONS.map(actionRoute),
    route({
      method: 'get',
      path: '/loan-applications/{id}/history',
      access: 'applications:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, query: HistoryQuery },
      handler: async (req, res) =>
        sendList(res, await s.history(req.valid.params.id, req.valid.query), req.valid.query.limit),
    }),
  ];
}
