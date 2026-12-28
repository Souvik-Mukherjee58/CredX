// scoring service (FR-ASM-02, FR-ML-02, FR-ML-03, ADR-0019): scores a loan application with the active scorecard,
// stores the result with its reason codes, and records a shadow result when a shadow model is set. The result is a
// recommendation to a human (ADR-0009): APPROVE or DECLINE by the model's cost-based threshold, or REFER with flag
// POLICY_ONLY when no model serves, the served model failed its integrity check, the scorer is too slow, or the borrower
// has no income.
import { businessRule, notFound } from '@credx/contracts/errors';
import { uuidv7 } from '../../platform/ids.js';
import { inTenantTx } from '../../platform/db.js';
import { recordResponse } from '../../platform/idempotency.js';
import { score as scoreModel, recommend } from './scorer.js';
import {
  SCORABLE,
  DRIFT_SAMPLE,
  within,
  featuresOf,
  shadowColumns,
  outcomeFields,
  toScoreDto,
} from './records.js';
import { featureDrift, MIN_SCORES } from './drift.js';
import * as repo from './scoring.repository.js';
import * as audit from '../audit/index.js';

/** @typedef {import('./scorer.js').Model} Model */
/** @typedef {import('./scorer.js').ScoreResult} ScoreResult */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').ScoreRequest>} ScoreRequest */
/** @typedef {{ active: Model | null, shadow: Model | null, integrityError: string | null }} LoadedModels */

/** @typedef {(model: Model, input: Record<string, number | string>) => ScoreResult | Promise<ScoreResult>} Scorer */
/**
 * A rule a later module adds before a score is taken on request (an open underwriting case refuses it), run in the
 * score's transaction. @typedef {(tx: import('knex').Knex.Transaction, orgId: string, applicationId: string) => Promise<void>} ScoreGuard
 */

/**
 * @param {{ db: import('knex').Knex, applications: import('../loan-applications/index.js').LoanApplicationsService,
 *   borrowers: import('../borrowers/index.js').BorrowersService, products: import('../loan-products/index.js').LoanProductsService,
 *   models: LoadedModels, scorer?: Scorer, budgetMs?: number }} deps
 */
export function createScoringService({
  db,
  applications,
  borrowers,
  products,
  models,
  scorer = scoreModel,
  budgetMs = 200,
}) {
  /** @type {ScoreGuard[]} */
  const guards = [];

  /** @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string} id @param {ScoreRequest} body */
  async function inputsFor(tx, orgId, id, body) {
    const app = await applications.findInTx(tx, orgId, id);
    if (!app) throw notFound('Loan application');
    if (!SCORABLE.includes(app.status))
      throw businessRule(`An application in ${app.status} cannot be scored.`);
    if (body.monthlyObligations.currency !== app.currency)
      throw businessRule('Obligations must be in the application currency.');
    const profile = await borrowers.scoringProfile(tx, orgId, app.borrower_id);
    if (profile.monthlyIncomeMinor === null)
      throw businessRule('The borrower has no declared monthly income.');
    const product = await products.requireProduct(tx, orgId, app.product_id);
    const input = featuresOf(
      {
        amountMinor: app.amount_minor,
        tenureMonths: app.tenure_months,
        maxAnnualRate: product.maxAnnualRate,
        incomeMinor: profile.monthlyIncomeMinor,
        employmentType: profile.employmentType,
      },
      body,
    );
    return { app, input };
  }

  /** The served result, or REFER without one. @param {Record<string, number | string> | null} input */
  async function served(input) {
    if (!input) return { model: null, result: null, flags: ['POLICY_ONLY', 'DTI_UNDEFINED'] };
    if (!models.active) {
      const reason = models.integrityError ? 'MODEL_INTEGRITY' : 'NO_ACTIVE_MODEL';
      return { model: null, result: null, flags: ['POLICY_ONLY', reason] };
    }
    const model = models.active;
    const started = performance.now();
    const result = await within(async () => scorer(model, input), budgetMs);
    if (!result || performance.now() - started > budgetMs)
      return { model: null, result: null, flags: ['POLICY_ONLY', 'SCORER_TIMEOUT'] };
    return { model, result, flags: [] };
  }

  /** Shadow result: recorded for comparison, never returned or used. @param {Record<string, number | string> | null} input */
  function shadowOf(input) {
    if (!models.shadow || !input) return null;
    const r = scoreModel(models.shadow, input);
    return {
      version: models.shadow.version,
      pd: r.pd,
      score: r.score,
      recommendation: recommend(models.shadow, r.pd),
      bins: r.bins,
    };
  }

  /**
   * Scores an application inside the caller's transaction and records the result and its audit event.
   * @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {{ id: string, body: ScoreRequest }} req
   * @param {{ userId: string }} actor
   */
  async function scoreInTx(tx, orgId, { id, body }, actor) {
    const started = performance.now();
    const { app, input } = await inputsFor(tx, orgId, id, body);
    const row = await repo.insert(tx, {
      organization_id: orgId,
      id: uuidv7(),
      application_id: app.id,
      ...outcomeFields(await served(input)),
      ...shadowColumns(shadowOf(input)),
      latency_ms: Math.ceil(performance.now() - started),
      created_by: actor.userId,
    });
    const dto = toScoreDto(row);
    await audit.record(tx, {
      orgId,
      actorId: actor.userId,
      action: 'application.scored',
      entityType: 'loan_application',
      entityId: app.id,
      after: { scoreId: dto.id, model: dto.model, recommendation: dto.recommendation, flags: dto.flags },
    });
    return dto;
  }

  /** POST /loan-applications/{id}/scores. @param {string} id @param {ScoreRequest} body @param {{ userId: string }} actor */
  function scoreApplication(id, body, actor) {
    return inTenantTx(db, async (tx, orgId) => {
      for (const guard of guards) await guard(tx, orgId, id);
      const dto = await scoreInTx(tx, orgId, { id, body }, actor);
      await recordResponse(tx, orgId, dto);
      return dto;
    });
  }

  /** One score by id, or null. @param {import('knex').Knex.Transaction} tx @param {string} orgId @param {string | null} id */
  async function findInTx(tx, orgId, id) {
    const row = id ? await repo.find(tx, orgId, id) : undefined;
    return row ? toScoreDto(row) : null;
  }

  /** @param {string} id @param {{ limit: number, cursor?: string }} page */
  function list(id, page) {
    return inTenantTx(db, async (tx, orgId) => {
      if (!(await applications.findInTx(tx, orgId, id))) throw notFound('Loan application');
      const result = await repo.list(tx, orgId, id, page);
      return { data: result.rows.map(toScoreDto), nextCursor: result.nextCursor };
    });
  }

  /** The loaded models with their role: the served one, and the shadow one whose bins sit in the shadow JSON. */
  function loaded() {
    /** @type {{ role: 'active' | 'shadow', shadow: boolean, model: Model }[]} */
    const out = [];
    if (models.active) out.push({ role: 'active', shadow: false, model: models.active });
    if (models.shadow) out.push({ role: 'shadow', shadow: true, model: models.shadow });
    return out;
  }

  /** PSI per feature of the tenant's recent scores, for the served and the shadow model (FR-ML-03). */
  function drift() {
    return inTenantTx(db, async (tx, orgId) => {
      const out = [];
      for (const { role, shadow, model } of loaded()) {
        const bins = await repo.recentBins(tx, orgId, {
          version: model.version,
          shadow,
          limit: DRIFT_SAMPLE,
        });
        out.push({ role, version: model.version, sample: bins.length, features: featureDrift(model, bins) });
      }
      return out;
    });
  }

  /**
   * Platform drift gauge source: aggregate PSI over every tenant's recent scores; no tenant in its labels. A feature
   * with too few scores has no value, because the alert compares the PSI alone.
   */
  async function platformDrift() {
    const out = [];
    for (const { shadow, model } of loaded()) {
      const bins = await repo.recentBinsAllTenants(db, {
        version: model.version,
        shadow,
        limit: DRIFT_SAMPLE,
      });
      for (const f of featureDrift(model, bins))
        if (f.counted >= MIN_SCORES)
          out.push({ model: `${model.name}@${model.version}`, feature: f.feature, psi: f.psi });
    }
    return out;
  }

  return {
    scoreApplication,
    scoreInTx,
    findInTx,
    list,
    drift,
    platformDrift,
    /** @param {ScoreGuard} g */
    registerScoreGuard: (g) => {
      guards.push(g);
    },
  };
}
/** @typedef {ReturnType<typeof createScoringService>} ScoringService */
