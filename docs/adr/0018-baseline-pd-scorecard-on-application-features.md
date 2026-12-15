# ADR-0018: Baseline PD scorecard on application and bureau-like features

## Status

Proposed (quality run of 2026-12-15; needs owner acceptance, see DECISIONS-PENDING item 18). Narrows the SDE-3 plan in [09 ML architecture](../architecture/09-ml-architecture.md) for the first model only.

## Date

2026-12-15

## Context

09 designs the probability-of-default model on 15 or more features computed from synthetic bank-statement transactions, with a Python service, SHAP, xgboost and a transaction-level generator. None of that exists yet: statement extraction, categorization and the profile build are SDE-2 work that has not been built. The quality run asks for a classic-ML scorecard with validation, fairness, explainability, serving and drift now.

## Decision

Build the first PD model on application-level and bureau-like fields that CredX already has or can take in the scoring request: DTI with the proposed EMI, revolving utilization, delinquencies in 24 months, credit inquiries in 6 months, credit-history length, monthly income (log) and employment type. Train it in `intelligence/credx_ml` on SYNTHETIC data from a seeded generator whose generating process is stated in `synthetic.py` and the model card. Keep everything else 09 asks for that applies to this model: out-of-time and walk-forward validation, AUC, Gini, KS, PR-AUC, Brier, calibration slope and intercept, reliability and expected calibration error, risk bands, bootstrap 95% intervals, a cost-based threshold, PSI between windows, the adverse impact ratio and equal-opportunity difference over synthetic protected attributes kept in a separate frame, mutual-information proxy analysis, a versioned feature module and a versioned reason dictionary. The challenger is scikit-learn's histogram gradient boosting (xgboost is mandated by the register but not installed in this run).

Version 1.0.0 failed the fairness gate on the synthetic protected attributes; 1.1.0 removes `history_months` (the proxy the analysis found) and passes. Code: `intelligence/credx_ml/`. Tests: `intelligence/tests/`. Evidence: `docs/evidence/phase-3/ml/`.

## Alternatives considered

- Wait for the transaction pipeline (SDE-2) before any model: leaves no model, no serving and no drift path to test.
- Use a public dataset: the run may not download one; the pipeline accepts one later through `--csv` and `--column-map` without code changes.

## Advantages

A complete, reproducible model lifecycle on data the platform can already collect; every number comes from a run saved as JSON.

## Disadvantages

The features are not the ones 09 specifies, so the model is a stand-in for the transaction-based PD model, not that model.

## Risks

Synthetic relationships are assumptions, not findings. Detection: the model card says so in its first section, and every model file is labelled SYNTHETIC.

## Consequences

When the SDE-2 profile build exists, a new feature version adds the 09 transaction features and the model is retrained; this ADR is then superseded.

## Related requirements

FR-ML-01, FR-ML-02, FR-ML-03, NFR-ML-01, NFR-ML-03, NFR-ML-08, NFR-ML-10

## Related open decisions

None
