// loan-applications module (FR-APP-01 to FR-APP-04): routes over the loan-applications service.
import { createLoanApplicationsService } from './loan-applications.service.js';
import { applicationRoutes } from './routes.js';
import { toApplicationDto } from './model.js';

export { toApplicationDto };
export { TERMINAL } from './state-machine.js';
export { APPLICATION_TOPIC } from './loan-applications.transitions.js';
/** @typedef {import('./loan-applications.service.js').LoanApplicationsService} LoanApplicationsService */
/** @typedef {import('./loan-applications.repository.js').ApplicationRow} ApplicationRow */

/** @param {Parameters<typeof createLoanApplicationsService>[0]} deps */
export function createLoanApplicationsModule(deps) {
  const service = createLoanApplicationsService(deps);
  return { service, routes: applicationRoutes(service) };
}
