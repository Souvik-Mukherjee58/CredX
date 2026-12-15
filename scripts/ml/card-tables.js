// Prints the metric tables of a model card from the pipeline's evaluation report (model-card rule: metric values
// come only from the report, never typed by hand). Usage: node scripts/ml/card-tables.js <metrics.json>
import fs from 'node:fs';

/** @param {number} v @param {number} [d] */
const n = (v, d = 4) =>
  v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false });
/** @param {{ low: number, high: number }} ci */
const ci = (ci) => `(${n(ci.low)} to ${n(ci.high)})`;

/** @param {any} m @returns {string[]} */
export function tables(m) {
  const s = m.scorecard.outOfTime;
  const c = m.challenger.outOfTime;
  const lines = [
    `Out-of-time window: months ${m.splits.outOfTimeFrom} onward, ${m.counts.outOfTime} applications, default rate ${n(s.defaultRate)}.`,
    '',
    '| Metric | Scorecard (95% CI) | Challenger (gradient boosting) |',
    '|---|---|---|',
    `| ROC-AUC | ${n(s.auc)} ${ci(s.bootstrap95.auc)} | ${n(c.auc)} ${ci(c.bootstrap95.auc)} |`,
    `| Gini | ${n(s.gini)} | ${n(c.gini)} |`,
    `| KS | ${n(s.ks)} ${ci(s.bootstrap95.ks)} | ${n(c.ks)} ${ci(c.bootstrap95.ks)} |`,
    `| PR-AUC | ${n(s.prAuc)} | ${n(c.prAuc)} |`,
    `| Brier score | ${n(s.brier)} ${ci(s.bootstrap95.brier)} | ${n(c.brier)} ${ci(c.bootstrap95.brier)} |`,
    `| Calibration slope / intercept | ${n(s.calibration.slope)} / ${n(s.calibration.intercept)} | ${n(c.calibration.slope)} / ${n(c.calibration.intercept)} |`,
    `| Expected calibration error | ${n(s.expectedCalibrationError)} | ${n(c.expectedCalibrationError)} |`,
    `| Train-window AUC (scorecard) | ${n(m.scorecard.train.auc)} | |`,
    '',
    '| Risk band | PD range | Count | Mean PD | Observed default rate |',
    '|---|---|---|---|---|',
    ...s.riskBands.map(
      (/** @type {any} */ b) =>
        `| ${b.band} | ${n(b.pdRange[0], 2)} to ${n(b.pdRange[1], 2)} | ${b.count} | ${n(b.meanPd)} | ${n(b.defaultRate)} |`,
    ),
    '',
    '| Walk-forward fold (test months) | Scorecard AUC | Challenger AUC |',
    '|---|---|---|',
    ...m.walkForward.map(
      (/** @type {any} */ f) =>
        `| ${f.testMonths[0]} to ${f.testMonths[1]} | ${n(f.scorecardAuc)} | ${n(f.challengerAuc)} |`,
    ),
    '',
    `Cost-based threshold: PD ${n(m.threshold.threshold, 2)} (approve a defaulter costs ${m.costs.approveBad}, decline a good borrower ${m.costs.declineGood}, in units of the loan amount); validation approval rate ${n(m.threshold.approvalRate)}, expected cost ${n(m.threshold.expectedCost)}.`,
    '',
    '| PSI, train vs out-of-time | Value |',
    '|---|---|',
    ...Object.entries(m.psiTrainVsOutOfTime).map(([k, v]) => `| ${k} | ${n(/** @type {number} */ (v))} |`),
  ];
  if (m.fairness) {
    lines.push(
      '',
      `Fairness limits: adverse impact ratio at least ${m.fairness.limits.adverseImpactRatioMin}, absolute equal-opportunity difference at most ${m.fairness.limits.equalOpportunityDifferenceMax}. Within limits overall: ${m.fairness.withinLimits}.`,
      '',
      '| Attribute (synthetic) | Reference group | Adverse impact ratio | Equal-opportunity difference | Within limits | Strongest proxy (mutual information) |',
      '|---|---|---|---|---|---|',
      ...Object.entries(m.fairness.attributes).map(([k, /** @type {any} */ a]) => {
        const p = a.proxies[0];
        return `| ${k} | ${a.reference} | ${n(a.adverseImpactRatio)} | ${n(a.equalOpportunityDifference)} | ${a.withinLimits} | ${p ? `${p.feature} ${n(p.mutualInformation)}` : 'none'} |`;
      }),
    );
  }
  return lines;
}

if (process.argv[2])
  process.stdout.write(`${tables(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))).join('\n')}\n`);
