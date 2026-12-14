// calculations module: stateless EMI and DTI endpoints (FR-FIN-01, FR-FIN-02).
import { schemas } from '@credx/contracts';
import { route } from '../../http/router.js';
import { sendData } from '../../http/respond.js';
import { emiResult, dtiResult } from './calculations.service.js';

export { emiResult, dtiResult };

export function createCalculationsModule() {
  const routes = [
    route({
      method: 'post',
      path: '/calculations/emi',
      access: 'calculations:use',
      schemas: { body: schemas.EmiRequest },
      handler: (req, res) => sendData(res, 200, emiResult(req.valid.body)),
    }),
    route({
      method: 'post',
      path: '/calculations/dti',
      access: 'calculations:use',
      schemas: { body: schemas.DtiRequest },
      handler: (req, res) => sendData(res, 200, dtiResult(req.valid.body)),
    }),
  ];
  return { routes };
}
