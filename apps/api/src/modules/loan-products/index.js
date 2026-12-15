// loan-products module (FR-PRD-01): routes over the loan-products service.
import { schemas } from '@credx/contracts';
import { z } from 'zod';
import { route } from '../../http/router.js';
import { sendData, sendList } from '../../http/respond.js';
import { createLoanProductsService } from './loan-products.service.js';

/** @typedef {import('./loan-products.service.js').LoanProductsService} LoanProductsService */
/** @typedef {import('./loan-products.service.js').ProductDto} ProductDto */

const ListQuery = schemas.ListQuery.extend({ status: z.enum(['ACTIVE', 'INACTIVE']).optional() });

/** @param {Parameters<typeof createLoanProductsService>[0]} deps */
export function createLoanProductsModule(deps) {
  const service = createLoanProductsService(deps);
  const routes = [
    route({
      method: 'get',
      path: '/loan-products',
      access: 'products:read',
      tenantScoped: true,
      schemas: { query: ListQuery },
      handler: async (req, res) => sendList(res, await service.list(req.valid.query), req.valid.query.limit),
    }),
    route({
      method: 'post',
      path: '/loan-products',
      access: 'products:manage',
      tenantScoped: true,
      idempotent: 201,
      schemas: { body: schemas.LoanProductCreate },
      handler: async (req, res) => {
        const p = await service.create(req.valid.body, req.auth.userId);
        sendData(res, 201, p, p.version);
      },
    }),
    route({
      method: 'patch',
      path: '/loan-products/{id}',
      access: 'products:manage',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, body: schemas.LoanProductUpdate, headers: schemas.IfMatchHeaders },
      handler: async (req, res) => {
        const change = {
          id: req.valid.params.id,
          version: req.valid.headers['if-match'],
          patch: req.valid.body,
        };
        const p = await service.update(change, req.auth.userId);
        sendData(res, 200, p, p.version);
      },
    }),
  ];
  return { service, routes };
}
