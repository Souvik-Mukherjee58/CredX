// Scorecard scorer (ADR-0019): PD, score, points and top-5 reason codes from an exported model document.
// Pure: no I/O. The arithmetic follows intelligence/credx_ml/scorecard.py in the same order, so results match the
// Python golden file within 1e-9 (tests/unit/scoring/scorer-golden.test.js). Floats are allowed here: these are model
// features and probabilities, never money (09 ML architecture, "Ratios").
import { z } from 'zod';

const Bin = z.strictObject({
  lower: z.number().nullable(),
  upper: z.number().nullable(),
  category: z.string().nullable(),
  woe: z.number(),
  points: z.number(),
  trainCount: z.int().min(0),
});
const FeatureSpec = z.strictObject({
  name: z.string().min(1),
  kind: z.enum(['numeric', 'categorical']),
  reason: z.string().min(1),
  reasonText: z.string().min(1),
  coefficient: z.number(),
  bins: z.array(Bin).min(1),
});
export const ModelDocument = z.strictObject({
  schemaVersion: z.literal(1),
  name: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  label: z.enum(['SYNTHETIC', 'EXTERNAL']),
  threshold: z.number().gt(0).lt(1),
  trainedOn: z.record(z.string(), z.unknown()),
  featureVersion: z.string().min(1),
  reasonDictionaryVersion: z.string().min(1),
  scaling: z.strictObject({
    pdo: z.number(),
    baseScore: z.number(),
    baseOdds: z.number(),
    factor: z.number(),
    offset: z.number(),
  }),
  intercept: z.number(),
  basePoints: z.number(),
  features: z.array(FeatureSpec).min(1),
});
/** @typedef {z.output<typeof ModelDocument>} Model */
/** @typedef {z.output<typeof FeatureSpec>} Feature */
/** @typedef {Record<string, number | string>} FeatureInput */

/** Index of the bin a value falls into; unknown categories fall into the last (OTHER) bin. @param {Feature} f @param {number | string} value */
export function binIndex(f, value) {
  if (f.kind === 'categorical') {
    const i = f.bins.findIndex((b) => b.category === value);
    return i === -1 ? f.bins.length - 1 : i;
  }
  const x = Number(value);
  const i = f.bins.findIndex((b) => (b.lower === null || x >= b.lower) && (b.upper === null || x < b.upper));
  return i === -1 ? f.bins.length - 1 : i;
}

/** @param {Feature} f */
const bestPoints = (f) => Math.max(...f.bins.map((b) => b.points));

/** Reason codes: the features where the applicant lost most points against the best bin, worst first, at most 5. @param {Model} model @param {number[]} points */
export function reasonCodes(model, points) {
  return model.features
    .map((f, i) => ({ f, i, lost: bestPoints(f) - points[i] }))
    .filter((r) => r.lost > 1e-9)
    .sort((a, b) => b.lost - a.lost || a.i - b.i)
    .slice(0, 5)
    .map((r) => ({ code: r.f.reason, text: r.f.reasonText }));
}

/** @param {Model} model @param {FeatureInput} input */
export function score(model, input) {
  const bins = model.features.map((f) => binIndex(f, input[f.name]));
  let logit = model.intercept;
  let total = model.basePoints;
  const points = model.features.map((f, i) => {
    const bin = f.bins[bins[i]];
    logit += f.coefficient * bin.woe;
    total += bin.points;
    return bin.points;
  });
  const pd = 1 / (1 + Math.exp(-logit));
  return { pd, logit, score: total, points, bins, reasons: reasonCodes(model, points) };
}
/** @typedef {ReturnType<typeof score>} ScoreResult */

/** APPROVE below the model's cost-based threshold, DECLINE at or above it (a recommendation to a human, ADR-0009). @param {Model} model @param {number} pd */
export const recommend = (model, pd) => (pd >= model.threshold ? 'DECLINE' : 'APPROVE');
