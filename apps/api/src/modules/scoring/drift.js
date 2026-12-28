// Drift on live inputs (FR-ML-03): PSI per feature between the training share of each scorecard bin and the share
// of recent scored applications in that bin. Thresholds from 09 ML architecture: below 0.10 normal, 0.10 to 0.25
// warning, above 0.25 alert (an alert creates a review task; it never retrains). Pure.

export const PSI_WARN = 0.1;
export const PSI_ALERT = 0.25;
/**
 * Fewer scores than this say nothing about drift: with 20 of them, inputs drawn from the training data itself reach the
 * alert four times in five, with 100 not once in 200 trials.
 */
export const MIN_SCORES = 100;
const EPSILON = 1e-6;

/** PSI of two count vectors over the same bins; 0 when either is empty. @param {number[]} expected @param {number[]} actual */
export function psi(expected, actual) {
  const e = expected.reduce((s, v) => s + v, 0);
  const a = actual.reduce((s, v) => s + v, 0);
  if (e === 0 || a === 0) return 0;
  let total = 0;
  for (let i = 0; i < expected.length; i += 1) {
    const pe = Math.max(expected[i] / e, EPSILON);
    const pa = Math.max(actual[i] / a, EPSILON);
    total += (pa - pe) * Math.log(pa / pe);
  }
  return total;
}

/** @param {number} value @returns {'normal' | 'warning' | 'alert'} */
export const level = (value) => {
  if (value > PSI_ALERT) return 'alert';
  return value >= PSI_WARN ? 'warning' : 'normal';
};

/**
 * PSI per feature from the bins chosen for each recent score (one array of bin indexes per score). `counted` is the
 * number of scores whose bin index for that feature is valid for the model; any other is left out of the PSI. Below
 * MIN_SCORES the level is normal, whatever the PSI.
 * @param {import('./scorer.js').Model} model @param {number[][]} scoredBins
 */
export function featureDrift(model, scoredBins) {
  return model.features.map((f, i) => {
    const live = f.bins.map(() => 0);
    let counted = 0;
    for (const bins of scoredBins) {
      const b = bins[i];
      if (Number.isInteger(b) && b >= 0 && b < live.length) {
        live[b] += 1;
        counted += 1;
      }
    }
    const value = psi(
      f.bins.map((b) => b.trainCount),
      live,
    );
    return { feature: f.name, psi: value, level: counted < MIN_SCORES ? 'normal' : level(value), counted };
  });
}
