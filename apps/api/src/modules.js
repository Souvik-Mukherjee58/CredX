// Composition root for the domain modules. Each module is created with explicit dependencies; lower modules
// never import higher ones (05 Module boundaries).
import { createOrganizationsModule } from './modules/organizations/index.js';
import { createIdentityModule } from './modules/identity/index.js';
import { createBorrowersModule } from './modules/borrowers/index.js';
import { createLoanProductsModule } from './modules/loan-products/index.js';
import { createLoanApplicationsModule } from './modules/loan-applications/index.js';
import { createDocumentsModule } from './modules/documents/index.js';
import { createCalculationsModule } from './modules/calculations/index.js';
import { createDashboardModule } from './modules/dashboard/index.js';
import { createAuditModule } from './modules/audit/index.js';
import { createScoringModule } from './modules/scoring/index.js';
import { createUnderwritingModule } from './modules/underwriting/index.js';

/** @param {import('./deps.js').AppDeps & { metrics?: import('./platform/metrics.js').Metrics }} deps */
export function createModules(deps) {
  const organizations = createOrganizationsModule(deps);
  const identity = createIdentityModule({ ...deps, organizations: organizations.service });
  const borrowers = createBorrowersModule({ ...deps, organizations: organizations.service });
  const products = createLoanProductsModule({ ...deps, organizations: organizations.service });
  const applications = createLoanApplicationsModule({
    ...deps,
    organizations: organizations.service,
    borrowers: borrowers.service,
    products: products.service,
    members: identity.service,
  });
  const documents = createDocumentsModule({
    ...deps,
    borrowers: borrowers.service,
    applications: applications.service,
  });
  const calculations = createCalculationsModule();
  const dashboard = createDashboardModule({
    ...deps,
    borrowers: borrowers.service,
    applications: applications.service,
  });
  const auditModule = createAuditModule(deps);
  const scoring = createScoringModule({
    ...deps,
    applications: applications.service,
    borrowers: borrowers.service,
    products: products.service,
  });
  const underwriting = createUnderwritingModule({
    ...deps,
    applications: applications.service,
    scoring: scoring.service,
    members: identity.service,
    products: products.service,
  });
  const routes = [
    ...identity.routes,
    ...organizations.routes,
    ...borrowers.routes,
    ...products.routes,
    ...applications.routes,
    ...documents.routes,
    ...calculations.routes,
    ...dashboard.routes,
    ...auditModule.routes,
    ...scoring.routes,
    ...underwriting.routes,
  ];
  return {
    routes,
    auth: identity,
    services: {
      organizations: organizations.service,
      borrowers: borrowers.service,
      products: products.service,
      applications: applications.service,
      documents: documents.service,
      documentActivity: documents.activity,
      dashboard: dashboard.service,
      scoring: scoring.service,
      underwriting: underwriting.service,
    },
  };
}
