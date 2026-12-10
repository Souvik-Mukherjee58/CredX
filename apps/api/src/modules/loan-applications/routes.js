// HTTP routes of the loan-applications module.
import { schemas } from '@credx/contracts';
import { z } from 'zod';
import { sendData, sendList, ifMatch } from '../../http/router.js';

/**
 * @param {{ list: Function, create: Function, get: Function, update: Function, history: Function, transition: Function,
 *   userGuards: Record<string, any>, afterSubmit: ((app: any, orgId: string) => Promise<void>)[] }} s
 * @returns {import('../../http/router.js').RouteDef[]}
 */
export function applicationRoutes({
  list,
  create,
  get,
  update,
  history,
  transition,
  userGuards,
  afterSubmit,
}) {
  const StatusList = z
    .string()
    .regex(/^[A-Z_]+(,[A-Z_]+)*$/)
    .refine(
      (v) => v.split(',').every((s) => schemas.ApplicationStatus.safeParse(s).success),
      'unknown status',
    );
  const ListQuery = schemas.ListQuery.extend({
    status: StatusList.optional(),
    borrowerId: schemas.Uuid.optional(),
    productId: schemas.Uuid.optional(),
  });
  const HistoryQuery = z.strictObject({
    limit: schemas.ListQuery.shape.limit,
    cursor: z.string().max(200).optional(),
  });
  /** @param {any} req */
  const userActor = (req) => ({
    actorType: /** @type {const} */ ('USER'),
    userId: req.auth.userId,
    permissions: req.auth.permissions,
  });

  return [
    {
      method: 'get',
      path: '/loan-applications',
      access: 'applications:read',
      tenantScoped: true,
      schemas: { query: ListQuery },
      handler: async (req, res) => {
        const { data, nextCursor } = await list(req.valid.query, req.auth.permissions);
        sendList(res, data, nextCursor, req.valid.query.limit);
      },
    },
    {
      method: 'post',
      path: '/loan-applications',
      access: 'applications:write',
      tenantScoped: true,
      schemas: { body: schemas.LoanApplicationCreate },
      handler: async (req, res) => {
        const a = await create(req.valid.body, req.auth);
        sendData(res, 201, a, a.version);
      },
    },
    {
      method: 'get',
      path: '/loan-applications/{id}',
      access: 'applications:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams },
      handler: async (req, res) => {
        const a = await get(req.valid.params.id, req.auth.permissions);
        sendData(res, 200, a, a.version);
      },
    },
    {
      method: 'patch',
      path: '/loan-applications/{id}',
      access: 'applications:write',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, body: schemas.LoanApplicationUpdate },
      handler: async (req, res) => {
        const a = await update(req.valid.params.id, ifMatch(req), req.valid.body, req.auth);
        sendData(res, 200, a, a.version);
      },
    },
    ...['submit', 'withdraw'].map((verb) => ({
      method: /** @type {const} */ ('post'),
      path: `/loan-applications/{id}/actions/${verb}`,
      access: 'applications:submit',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, body: schemas.StateActionRequest },
      handler: async (/** @type {any} */ req, /** @type {import('express').Response} */ res) => {
        const { dto, row } = await transition(
          req.valid.params.id,
          verb,
          ifMatch(req),
          req.valid.body,
          userActor(req),
          userGuards[verb],
        );
        if (verb === 'submit') for (const hook of afterSubmit) await hook(row, row.organization_id);
        sendData(res, 200, dto, dto.version);
      },
    })),
    {
      method: 'get',
      path: '/loan-applications/{id}/history',
      access: 'applications:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, query: HistoryQuery },
      handler: async (req, res) => {
        const { data, nextCursor } = await history(req.valid.params.id, req.valid.query);
        sendList(res, data, nextCursor, req.valid.query.limit);
      },
    },
  ];
}
