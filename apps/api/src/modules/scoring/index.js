// scoring module (FR-ASM-02, FR-ML-01 to FR-ML-04, ADR-0019): PD scorecard served from exported JSON, a SHA-256
// checked registry with shadow and rollback, and drift. A model that fails its integrity check is refused: the
// module still starts and every score is REFER with flag POLICY_ONLY until the registry is fixed.
import path from 'node:path';
import { z } from 'zod';
import { schemas } from '@credx/contracts';
import { route } from '../../http/router.js';
import { sendData, sendList } from '../../http/respond.js';
import { loadRegistry, ModelIntegrityError } from './registry.js';
import { runWithContext } from '../../platform/context.js';
import { uuidv7 } from '../../platform/ids.js';
import { createScoringService } from './scoring.service.js';

export { ModelIntegrityError };
// Registry operations for the model CLI (scripts/models.js); modules and scripts use the module index only.
export { readRegistry, rollback, activate, writeRegistry, loadVerified } from './registry.js';
/** @typedef {import('./scoring.service.js').LoadedModels} LoadedModels */
/** @typedef {import('./scoring.service.js').ScoringService} ScoringService */

/** Default model directory: apps/api/models. */
export const MODEL_DIR = path.resolve(import.meta.dirname, '..', '..', '..', 'models');

const ScoresQuery = z.strictObject({
  limit: schemas.ListQuery.shape.limit,
  cursor: z.string().max(200).optional(),
});

/** Loads the registry; an integrity failure is logged and leaves no model serving. @param {string} dir @param {import('pino').Logger} logger @returns {LoadedModels} */
export function loadModels(dir, logger) {
  // A start-up task gets its own request id, like a request, so its log lines can be traced (NFR-OBS-01).
  return runWithContext({ requestId: uuidv7() }, () => loadWithLog(dir, logger));
}

/** @param {string} dir @param {import('pino').Logger} logger @returns {LoadedModels} */
function loadWithLog(dir, logger) {
  try {
    const { registry, active, shadow } = loadRegistry(dir);
    logger.info({ active: registry.active, shadow: registry.shadow }, 'model registry loaded');
    return { active, shadow, integrityError: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err: message }, 'model registry refused');
    return { active: null, shadow: null, integrityError: message };
  }
}

/**
 * @param {Omit<Parameters<typeof createScoringService>[0], 'models'> & { logger: import('pino').Logger,
 *   config: import('../../config/index.js').Config, models?: LoadedModels, metrics?: import('../../platform/metrics.js').Metrics }} deps
 */
export function createScoringModule(deps) {
  const models = deps.models ?? loadModels(deps.config.MODEL_DIR ?? MODEL_DIR, deps.logger);
  const service = createScoringService({ ...deps, models, budgetMs: deps.config.SCORE_BUDGET_MS });
  deps.metrics?.useDriftSource(service.platformDrift);
  const routes = [
    route({
      method: 'post',
      path: '/loan-applications/{id}/scores',
      access: 'assessments:run',
      tenantScoped: true,
      idempotent: 201,
      schemas: { params: schemas.IdParams, body: schemas.ScoreRequest },
      handler: async (req, res) =>
        sendData(res, 201, await service.scoreApplication(req.valid.params.id, req.valid.body, req.auth)),
    }),
    route({
      method: 'get',
      path: '/loan-applications/{id}/scores',
      access: 'assessments:read',
      tenantScoped: true,
      schemas: { params: schemas.IdParams, query: ScoresQuery },
      handler: async (req, res) =>
        sendList(res, await service.list(req.valid.params.id, req.valid.query), req.valid.query.limit),
    }),
    route({
      method: 'get',
      path: '/models/drift',
      access: 'models:read',
      tenantScoped: true,
      handler: async (_req, res) => sendData(res, 200, await service.drift()),
    }),
  ];
  return { service, routes, models };
}
