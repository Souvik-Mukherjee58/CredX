// Pure parts of scoring (FR-ASM-02, ADR-0019): model inputs, the scorer time budget, and the stored and returned
// shapes of a score. No I/O.
import { dti, emi, parseRate, majorUnits } from '@credx/contracts/finance';
import { recommend } from './scorer.js';

/** @typedef {import('./scorer.js').Model} Model */
/** @typedef {import('./scorer.js').ScoreResult} ScoreResult */
/** @typedef {import('./scoring.repository.js').ScoreRow} ScoreRow */
/** @typedef {import('zod').output<typeof import('@credx/contracts/schemas').ScoreRequest>} ScoreRequest */

/** Statuses in which an application may be scored: submitted and not yet decided. */
export const SCORABLE = Object.freeze([
  'SUBMITTED',
  'IN_ASSESSMENT',
  'ASSESSED',
  'IN_UNDERWRITING',
  'PENDING_APPROVAL',
]);
export const DRIFT_SAMPLE = 500;

/** Resolves with the scorer's result, or null when it takes longer than `ms`. @param {() => Promise<ScoreResult>} fn @param {number} ms */
export async function within(fn, ms) {
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  /** @type {Promise<null>} */
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([fn(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The feature formulas this API implements; a model trained on another version is refused. */
export const FEATURE_VERSION = '1';
/** Employment categories the model knows; anything else is OTHER (Python `normalize_employment`). */
export const EMPLOYMENT_TYPES = Object.freeze(['SALARIED', 'SELF_EMPLOYED', 'OTHER']);

/** @param {number} value @param {number} upper */
const clip = (value, upper) => Math.min(Math.max(value, 0), upper);

/**
 * @typedef {{ dti: number, utilization: number, delinquencies_24m: number, inquiries_6m: number,
 *   history_months: number, monthly_income: number, employment_type: string }} RawFeatures
 */

/**
 * The feature transform of `intelligence/credx_ml/features.py` `build`, formula for formula: ratios clipped (DTI at 5,
 * utilization at 1.5), counts floored at 0, log of income floored at 1, employment normalized. Its parity with Python
 * is checked on the Python golden file `tests/fixtures/feature-golden.json`.
 * @param {RawFeatures} raw
 */
export function transformFeatures(raw) {
  const employment = String(raw.employment_type).trim().toUpperCase();
  return {
    dti: clip(raw.dti, 5),
    utilization: clip(raw.utilization, 1.5),
    delinquencies_24m: Math.max(raw.delinquencies_24m, 0),
    inquiries_6m: Math.max(raw.inquiries_6m, 0),
    history_months: Math.max(raw.history_months, 0),
    log_income: Math.log(Math.max(raw.monthly_income, 1)),
    employment_type: EMPLOYMENT_TYPES.includes(employment) ? employment : 'OTHER',
  };
}

/**
 * Model inputs (09 "Feature definitions", FEATURE_VERSION 1). DTI is the contract DTI (4 places) with the EMI at the
 * product's maximum rate, the conservative choice before pricing; then the shared transform. Null without any income:
 * there is no DTI then, and a person decides (financial-data architecture, "Division by zero").
 * @param {{ amountMinor: string, tenureMonths: number, maxAnnualRate: string, incomeMinor: string, employmentType: string }} app
 * @param {ScoreRequest} body
 */
export function featuresOf(app, body) {
  if (BigInt(app.incomeMinor) === 0n) return null;
  const proposed = emi(BigInt(app.amountMinor), parseRate(app.maxAnnualRate), app.tenureMonths);
  const ratio = dti(BigInt(app.incomeMinor), BigInt(body.monthlyObligations.amountMinor), proposed);
  return transformFeatures({
    dti: Number(ratio.dti),
    utilization: Number(body.bureau.utilization),
    delinquencies_24m: body.bureau.delinquencies24m,
    inquiries_6m: body.bureau.inquiries6m,
    history_months: body.bureau.historyMonths,
    monthly_income: majorUnits(BigInt(app.incomeMinor)),
    employment_type: app.employmentType,
  });
}

/** SQL NULL when there is no shadow model, JSON otherwise. @param {unknown} shadow */
export const shadowJson = (shadow) => (shadow === null ? null : JSON.stringify(shadow));

/**
 * The shadow result as stored: its JSON, and its model version in a column of its own, which the drift gauge's index
 * can use under row-level security. @param {{ version: string } | null} shadow
 */
export const shadowColumns = (shadow) => ({
  shadow: shadowJson(shadow),
  shadow_version: shadow?.version ?? null,
});

/**
 * Columns of the served outcome: the model's result, or REFER with its flags and no model.
 * @param {{ model: Model | null, result: ScoreResult | null, flags: string[] }} outcome
 */
export function outcomeFields({ model, result, flags }) {
  if (!model || !result)
    return {
      model_name: null,
      model_version: null,
      feature_version: null,
      pd: null,
      score: null,
      recommendation: 'REFER',
      flags,
      reasons: '[]',
      bins: [],
    };
  return {
    model_name: model.name,
    model_version: model.version,
    feature_version: model.featureVersion,
    pd: String(result.pd),
    score: String(result.score),
    recommendation: recommend(model, result.pd),
    flags,
    reasons: JSON.stringify(result.reasons),
    bins: result.bins,
  };
}

/** @param {ScoreRow} r @returns {import('@credx/contracts/responses').CreditScore} */
export const toScoreDto = (r) => ({
  id: r.id,
  applicationId: r.application_id,
  model: r.model_version
    ? { name: r.model_name, version: r.model_version, featureVersion: r.feature_version }
    : null,
  pd: r.pd,
  score: r.score,
  recommendation: r.recommendation,
  flags: r.flags,
  reasons: r.reasons,
  latencyMs: r.latency_ms,
  createdAt: r.created_at.toISOString(),
});
