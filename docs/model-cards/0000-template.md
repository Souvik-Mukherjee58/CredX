# Model card: <model name> <version>

Copy this file to `docs/model-cards/<model-name>-<version>.md` for every registered model version (NFR-ML-11).

**Rules for every card:**
- **Metric values** come only from the pipeline's evaluation report. Never type them in by hand.
- **Synthetic-data statement:** state plainly that results on synthetic data show the pipeline works and **do not** show real-world predictive power.
- **Guidance:** see [09 ML architecture](../architecture/09-ml-architecture.md) for definitions.

## Model name and version

- Name:
- Version:
- Artifact SHA-256:
- Git commit:
- Status (CANDIDATE / VALIDATED / APPROVED / REJECTED / RETIRED):

## Purpose and intended use

What decision this model informs, for whom, and how its output is shown. Models recommend; a human decides (ADR-009).

## Out-of-scope uses

Uses this model must not be put to. For example: automatic approval or rejection, pricing, or populations not represented in the training data.

## Training data

- Generator version:
- Generator configuration file:
- Dataset hash (SHA-256):
- Booking period covered:
- Number of records and base rate per split:
- Statement: synthetic data generated in the repository; results do not demonstrate real-world performance.

## Features and feature version

- Feature version (`FEATURE_VERSION`):
- Feature list (names and groups):
- Excluded attributes confirmed absent (age, gender, religion, caste, location below state level, marital status):

## Label

Definition (for example 90+ DPD within 12 months of booking), outcome window, and how immature loans were excluded.

## Splits

Train, validation and test booking months; confirmation that there is no overlap; the leakage check result.

## Metrics

All values come from the evaluation report on the out-of-time test window, with 95% bootstrap confidence intervals, for the baseline and this model.

| Metric | Baseline (CI) | This model (CI) |
|---|---|---|
| ROC-AUC | | |
| Gini | | |
| KS | | |
| PR-AUC | | |
| Brier score | | |
| Metrics by risk band | | |

Adoption margin set before training:

Reproducibility check (two runs, same hash, commit and seed; tolerance 1e-6):

## Calibration

Method (Platt or isotonic), reliability plot reference, expected calibration error, calibration slope and intercept.

## Fairness evaluation

Adverse-impact ratio and equal-opportunity difference per protected attribute group; proxy analysis (mutual information per feature and attribute); remediation decided and why. Publish the results whatever they show. Do not state that the model is fair.

## Explainability method

Explainer (TreeExplainer or LinearExplainer), reason dictionary version, and examples of top-5 reason codes in plain language.

## Limitations

Known weaknesses, assumptions inherited from the synthetic generator, populations or conditions where the model is unreliable.

## Approval

- Approver (RISK_MANAGER):
- Date:
- Evidence reviewed (evaluation report, fairness report, this card):
- Conditions of approval:

## Monitoring thresholds

- PSI warning: 0.1. PSI alert: 0.25 (per top-10 feature and the score).
- Performance review trigger as outcomes mature:
- Alerts create a review task; they never retrain automatically.

## Change log

| Date | Version | Change | By |
|---|---|---|---|
