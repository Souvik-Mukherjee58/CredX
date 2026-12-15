// borrowers module (FR-BOR-01 to FR-BOR-03, NFR-SEC-04): routes over the borrowers service.
import { schemas } from '@credx/contracts';
import { z } from 'zod';
import { route } from '../../http/router.js';
import { sendData, sendList } from '../../http/respond.js';
import { createBorrowersService } from './borrowers.service.js';

/** @typedef {import('./borrowers.service.js').BorrowersService} BorrowersService */

const ListQuery = schemas.ListQuery.extend({ q: z.string().trim().min(1).max(100).optional() });
const UnmaskQuery = z.strictObject({ unmask: z.enum(['true', 'false']).optional() });
const IdAndVersion = { params: schemas.IdParams, headers: schemas.IfMatchHeaders };

/** @param {Parameters<typeof createBorrowersService>[0]} deps */
export function createBorrowersModule(deps) {
  const service = createBorrowersService(deps);
  const routes = [
    route({
      method: 'get',
      path: '/borrowers',
      access: 'borrowers:read',
      tenantScoped: true,
      schemas: { query: ListQuery },
      handler: async (req, res) => sendList(res, await service.list(req.valid.query), req.valid.query.limit),
    }),
    route({
      method: 'post',
      path: '/borrowers/search',
      access: 'borrowers:read',
      tenantScoped: true,
      schemas: { body: schemas.BorrowerSearchRequest },
      handler: async (req, res) =>
        sendList(res, { data: await service.search(req.valid.body), nextCursor: null }, 25),
    }),
    route({
      method: 'post',
      path: '/borrowers',
      access: 'borrowers:write',
      tenantScoped: true,
      idempotent: 201,
      schemas: { body: schemas.BorrowerCreate },
      handler: async (req, res) => {
        const b = await service.create(req.valid.body, req.auth.userId);
        sendData(res, 201, b, b.version);
      },
    }),
    route({
      method: 'get',
      path: '/borrowers/{id}',
      access: 'borrowers:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, query: UnmaskQuery },
      handler: async (req, res) => {
        const b = await service.get(req.valid.params.id, {
          unmask: req.valid.query.unmask === 'true',
          actorId: req.auth.userId,
          permissions: req.auth.permissions,
        });
        sendData(res, 200, b, b.version);
      },
    }),
    route({
      method: 'patch',
      path: '/borrowers/{id}',
      access: 'borrowers:write',
      tenantScoped: true,
      schemas: { ...IdAndVersion, body: schemas.BorrowerUpdate },
      handler: async (req, res) => {
        const change = {
          id: req.valid.params.id,
          version: req.valid.headers['if-match'],
          patch: req.valid.body,
        };
        const b = await service.update(change, req.auth.userId);
        sendData(res, 200, b, b.version);
      },
    }),
    route({
      method: 'delete',
      path: '/borrowers/{id}',
      access: 'borrowers:write',
      tenantScoped: true,
      schemas: IdAndVersion,
      handler: async (req, res) => {
        await service.remove(req.valid.params.id, req.valid.headers['if-match'], req.auth.userId);
        res.status(204).end();
      },
    }),
  ];
  return { service, routes };
}
