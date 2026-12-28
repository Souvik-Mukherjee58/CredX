# 09 ML architecture (A9)

This document specifies how CredX generates training data, builds features, trains, evaluates, explains, serves and monitors its models.

- **Source:** derived from blueprint section 9 and ADR-006 and ADR-009 in the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:** [Data processing architecture](data-processing-architecture.md), [10 Event architecture](10-event-architecture.md), [06 Domain model](06-domain-model.md) (ModelVersion state machine), [model card template](../model-cards/0000-template.md).
- **Requirements:** FR-ASM-02, FR-ASM-03, FR-ML-01 to FR-ML-04, FR-PF-03 to FR-PF-05, FR-FIN-05, NFR-ML-01 to NFR-ML-11, NFR-PERF-03 and NFR-PERF-04 in [04 Requirements](../product/04-requirements.md).

**What CredX ML is and is not:**
- **Purpose:** it produces calibrated probabilities and reason codes that inform a human underwriter. It never replaces one (ADR-009, FR-UW-07).
- **Excluded:** no generative model, no LLM, no OCR or image model, no feature-store product.
- **PyTorch:** used only where it beats a baseline.
- **Level:** everything here is designed for SDE-3 unless marked otherwise.

## Principles

1. **Baseline first.** Every capability starts with a simple, interpretable baseline. A more complex model is adopted only if it beats the baseline on the out-of-time test window by a margin set **before** training and recorded in its model card (NFR-ML-09).
2. **No fabricated metrics.** Every metric value in Phase A documents is **TBD at SDE-3**. Values appear only in evaluation reports produced by the pipeline.
3. **Synthetic data only.** All training data is generated in the repository. Results on synthetic data show the pipeline works; they **do not** show real-world predictive power (NFR-ML-11).
4. **Reproducibility.** Same dataset hash, code commit and seed give identical metrics within 1e-6 (NFR-ML-01).
5. **Humans decide.** Model output is a recommendation input (FR-ASM-02).
6. **Python computes, Node writes.** The intelligence service never connects to PostgreSQL, MongoDB or Redis. Registration, inference records and metrics are written by Node ([05 System architecture](05-system-architecture.md)).

## Synthetic data generator

**Where it lives:** `intelligence/credx_ml/synth/`. Its configuration is a versioned file such as `synth/config/v1.toml`, read with the Python standard library `tomllib`.

**Calendar horizon:**
- **Booking window:** loans are booked over 18 months.
- **History per borrower:** 12 months of statement history before application, and up to 12 months of repayment after booking. That gives the blueprint's 24 months of transactions per borrower.
- **Total span:** 30 months.

**Entities:**

| Entity | Generated attributes |
|---|---|
| Borrower | id, employment type, region (state level only), synthetic protected attributes for fairness evaluation only (age band, gender, marital status), latent "financial discipline" factor (unobserved) |
| Account | bank code (synthetic), opening balance, overdraft flag |
| Monthly income process | salaried: fixed pay date, base pay, raise and job-loss events; self-employed: lognormal receipts with seasonality |
| Expense categories | rent, utilities, insurance, discretionary, cash withdrawals, gambling (a small share of borrowers) drawn per month as shares of income with noise |
| Obligations | 0 to 3 existing loans with EMIs, start and end months |
| Loan | product, amount, tenure, rate, booking month |
| Repayments | per instalment: paid on time, late (days late), part-paid or missed, driven by the hazard model below |

**Causal assumptions** (stated in the config and the model card; they are assumptions, not findings):
1. Default hazard rises with DTI.
2. Default hazard rises with income volatility (coefficient of variation).
3. Default hazard rises with bounce frequency.
4. Default hazard falls with average balance relative to income.
5. Job loss (salaried) or a revenue shock (self-employed) sharply raises the hazard for the following months.
6. A latent discipline factor affects both spending behaviour and repayment, and is **not** observable by models.
7. Protected attributes have **no** direct causal effect on default in the base configuration. A separate configuration can inject a correlation through region or income, so the proxy analysis has something to find.

**Noise and unobserved factors:**
- **Noise:** Gaussian noise on amounts, random transaction timing, random description variants (for NLP training), and a random fraction of statements with layout quirks (for the parsers).
- **Unobserved factors:** the latent discipline factor and macro shocks by month are never exposed as features.

**Reproducibility:**
- **Seed:** each run takes a seed.
- **Dataset files:** written as CSV with sorted rows and fixed decimal formatting.
- **Dataset hash:** the SHA-256 of the concatenated files is the dataset hash, recorded in the model card and in `model_versions.training_data_sha256` (FR-ML-01).
- **Generator version:** the generator has a semantic version recorded alongside the hash.

**Protected attributes** are generated only for fairness evaluation. They are written to a separate file and never joined into the feature matrix (NFR-ML-10).

## Labels, splits, leakage and imbalance

- **Label (PD):** default = 90+ DPD within 12 months of booking, configurable. Only loans with a full 12-month outcome window are labelled. Younger loans are excluded, not treated as non-defaults.
- **Label (repayment miss, FR-PF-05):** the next instalment is not fully paid within 7 days of its due date (configurable).
- **Splits:** out-of-time by booking month (NFR-ML-06).
  - **Train:** months 1–12.
  - **Validate:** months 13–15. Used for model selection, calibration and thresholds.
  - **Test:** months 16–18. Used once, for the final report.
  - **Random split:** reported only as a contrast.
- **Leakage guard** (NFR-ML-05):
  - **Source timestamps:** every feature function declares the source records it reads, and each source record carries its timestamp.
  - **Pytest check:** fails the pipeline if any source timestamp is at or after the application's `submitted_at`, or the prediction date for behavioural models.
  - **Fixture test:** a fixture with one late transaction must make the check fail.
- **Class imbalance** (NFR-ML-07):
  - **Base rate:** the default base rate is reported per split.
  - **Weighting:** logistic regression uses class weights, and XGBoost uses `scale_pos_weight` = negatives / positives on the training split only.
  - **Calibration:** done on the unweighted validation data, so weighting does not distort probabilities.
  - **Reporting:** PR-AUC is always reported next to ROC-AUC.

## Feature definitions

**Shared feature module:**
- **Location:** features are defined once, in the versioned module `intelligence/credx_ml/features/`, and used by both training and inference (offline and online parity).
- **Versioning:** the module exports `FEATURE_VERSION`. Every inference stores the feature version and the SHA-256 of its canonical feature vector (FR-ML-02, NFR-ML-04).
- **Change rule:** changing any formula bumps the version.

**Shared definitions for the formulas below:**
- **W:** the 6 complete months before the cut-off, as in the [profile build](data-processing-architecture.md).
- **Covered months:** as defined there.
- **Money:** amounts in minor units converted to Decimal.
- **Ratios:** floats are allowed for model features only. They are never used for money stored or returned.

| # | Feature | Group | Exact formula | Source |
|---|---|---|---|---|
| 1 | income_median | Income | Median over covered months of Σ SALARY + BUSINESS_INCOME credits | transactions |
| 2 | income_cv | Income | Population std / mean of monthly income (0 if mean 0, with flag 3) | transactions |
| 3 | income_zero_flag | Income | 1 if mean monthly income is 0, else 0 | transactions |
| 4 | months_with_income | Income | Count of covered months with income > 0 | transactions |
| 5 | essential_ratio | Expense | (RENT + UTILITIES + INSURANCE + EMI debits) / Σ debits excluding TRANSFER_SELF | transactions |
| 6 | discretionary_ratio | Expense | (Σ debits − essential − CASH_WITHDRAWAL − TRANSFER_SELF) / Σ debits excluding TRANSFER_SELF | transactions |
| 7 | rent_to_income | Expense | Monthly average RENT debits / income_median (0 if income 0) | transactions |
| 8 | existing_emi_to_income | Obligations | Recurring EMI obligations / income_median | transactions |
| 9 | declared_obligations_to_income | Obligations | Declared obligations not detected / income_median | application |
| 10 | dti_with_proposed | Obligations | (obligations + proposed EMI) / income_median, capped at 10 | transactions, application |
| 11 | avg_balance_to_income | Liquidity | avg end-of-day balance / income_median | transactions |
| 12 | min_balance_to_income | Liquidity | min end-of-day balance / income_median | transactions |
| 13 | days_below_threshold | Liquidity | Days in W with end-of-day balance below 10% of income_median (threshold configurable) | transactions |
| 14 | bounce_count | Stress | Count of BOUNCE_CHARGE in W | transactions |
| 15 | cash_withdrawal_share | Stress | CASH_WITHDRAWAL debits / Σ debits excluding TRANSFER_SELF | transactions |
| 16 | gambling_share | Stress | GAMBLING debits / Σ debits excluding TRANSFER_SELF | transactions |
| 17 | amount_to_income | Application | Requested amount / (income_median × 12) | application |
| 18 | tenure_months | Application | Requested tenure | application |
| 19 | product_code | Application | One-hot encoded product code | application |
| 20 | dpd_max_6m | Behavioural | Maximum DPD in the last 6 months before the prediction date | repayment_events |
| 21 | part_payment_count_6m | Behavioural | Instalments part-paid in the last 6 months | repayment_events |
| 22 | payment_date_drift | Behavioural | Mean (paid_on − due_date) in days over the last 6 paid instalments | repayment_events |
| 23 | months_on_book | Behavioural | Months since booking | loans |

**Never features (NFR-ML-10):** age, gender, religion, caste, location below state level and marital status. Model registration rejects a feature list containing them.

## Model catalogue

| Capability | Baseline | Candidate | Key metrics | Adoption rule | Requirement | Level |
|---|---|---|---|---|---|---|
| Credit scorecard | Rules plus points scorecard in Node (policy-driven) | None | Approval rate, bad rate by band | Policy published by RISK_MANAGER | FR-ASM-01 | SDE-2 |
| Probability of default | Logistic regression on weight-of-evidence bins | XGBoost with monotone constraints (for example PD non-decreasing in dti_with_proposed and bounce_count) | ROC-AUC, KS, Gini, PR-AUC, Brier, calibration slope and intercept | Candidate beats baseline on the test window by the recorded margin; all values TBD at SDE-3 | FR-ASM-02, NFR-ML-09 | SDE-3 |
| Calibration | Platt scaling | Isotonic regression, only if the validation set is large enough (minimum events set at SDE-3) | Reliability curve, expected calibration error, slope and intercept | Lower expected calibration error on validation | NFR-ML-08 | SDE-3 |
| Repayment-miss prediction | Logistic regression on behavioural features | XGBoost | ROC-AUC, recall at a fixed alert budget | Higher recall at the same alert budget | FR-PF-05 | SDE-3 |
| Risk segmentation | Rule-based grades from PD bands | K-means on scaled features, k by silhouette score and business review | Segment stability, bad-rate separation | Better separation and stability; reviewed by RISK_MANAGER | FR-PF-04 | SDE-3 |
| Anomaly detection | Robust z-scores (median and MAD) on monthly cash flow | Isolation Forest | Precision on injected synthetic anomalies | Higher precision at the same alert rate | FR-PF-03 | SDE-3 |
| Cash-flow forecast (3 months) | Seasonal naive and moving average | PyTorch LSTM or small MLP | MAE and MAPE against the baseline | Lower MAE and MAPE on the held-out window; otherwise PyTorch is not used | FR-FIN-05 | SDE-3 |
| Transaction categorizer | Rules plus TF-IDF with logistic regression | Fine-tuned DistilBERT-class discriminative classifier (Hugging Face Transformers, PyTorch) | Macro-F1, p95 latency per batch of 100 | Macro-F1 at least 3 points higher **and** p95 under 50 ms per batch of 100 (target) | FR-TXN-02 | SDE-2 baseline, SDE-3 candidate |
| Document classifier | Keyword features plus TF-IDF and linear SVM | None planned | Per-class precision and recall | Not applicable | FR-DOC-04 | SDE-2 |

## Evaluation protocol

Every candidate and baseline is evaluated on the **out-of-time test window** by an evaluation job independent of training (FR-ML-01, NFR-ML-09). The report includes:

| Metric | Definition used | Values |
|---|---|---|
| ROC-AUC | Area under the ROC curve | TBD at SDE-3 |
| Gini | 2 × ROC-AUC − 1 | TBD at SDE-3 |
| KS | Maximum distance between the cumulative score distributions of defaulters and non-defaulters | TBD at SDE-3 |
| PR-AUC | Area under the precision-recall curve, reported with the base rate | TBD at SDE-3 |
| Brier score | Mean squared error of predicted probabilities | TBD at SDE-3 |
| Calibration slope and intercept | Logistic regression of the outcome on the logit of the predicted PD | TBD at SDE-3 |
| Reliability plot and expected calibration error | 10 equal-frequency bins (configurable) | TBD at SDE-3 |
| Metrics by risk band | Default rate, count and mean PD per risk grade | TBD at SDE-3 |
| Bootstrap confidence intervals | 95% intervals from 1,000 bootstrap resamples of the test set (configurable), for every metric above | TBD at SDE-3 |

**Reproducibility check (NFR-ML-01):** two full runs with the same dataset hash, git commit and seed must produce identical metrics within 1e-6. The SDE-3 gate needs both reports as evidence.

## Fairness evaluation

Fairness is evaluated before any model is approved, and the results are published whatever they show (NFR-ML-03). CredX never claims a model is fair; it reports what was measured.

- **Attributes:** the synthetic protected attributes (age band, gender, marital status), plus region at state level.
- **Adverse impact ratio:** for each attribute group, the approval-recommendation rate divided by the rate of the most favoured group.
- **Equal-opportunity difference:** the difference in true-positive rate (good borrowers correctly recommended) between each group and the reference group.
- **Proxy analysis:** the mutual information between each model feature and each protected attribute (NFR-ML-10), with the top proxies listed.
- **Values:** all TBD at SDE-3 (Principal level for the full validation report).
- **Remediation options** (decided by a human, recorded in the model card):
  - remove or coarsen a proxy feature;
  - add monotone or other constraints;
  - reweight the training data;
  - adjust thresholds by policy, with documented rationale;
  - decline to approve the model.

## Explainability

- **Explainers:** SHAP `TreeExplainer` for tree models and `LinearExplainer` for logistic regression compute per-prediction contributions (NFR-ML-02).
- **Reason codes:**
  - The **top 5 adverse** contributions (those that raise PD) are mapped to reason codes through a **versioned reason dictionary**, for example `HIGH_DTI`, `INCOME_VOLATILE`, `RECENT_BOUNCES`, `LOW_BALANCE_BUFFER`, `HIGH_CASH_WITHDRAWAL`.
  - Each code has plain-language text, for example HIGH_DTI: "Existing EMIs take a high share of monthly income".
- **Storage:** each reason is stored with the inference record (code, SHAP contribution as a decimal string, dictionary version) and copied into `assessment_reasons` with source MODEL (FR-ML-02, FR-ASM-02).
- **Unknown codes:** a feature with no dictionary entry is stored with its raw code and flagged, never dropped.
- **What underwriters see:** the policy and scorecard reasons beside the model's top-5 reasons, the PD and risk grade, the model name and version, and a clear **POLICY_ONLY** badge when the model was unavailable.

## Lifecycle

The states are defined in the ModelVersion state machine in [06 Domain model](06-domain-model.md).

1. **Train.** `make train MODEL=pd` runs in the Python project. It produces the artifact, a manifest (git commit, dataset hash, seed, library versions, feature version, metrics) and a draft model card, in `/models/{name}/{version}`.
2. **Register (CANDIDATE).** A Node worker command reads the manifest and inserts a `model_versions` row with `artifact_sha256`, `training_data_sha256`, `git_commit`, feature list and metrics (FR-ML-01). Python does not write to the database.
3. **Validate.** The independent evaluation job, the champion-challenger comparison and the fairness report are attached. The version becomes VALIDATED or REJECTED.
4. **Approve.** A RISK_MANAGER approves (`models:approve`). Before Staff level this is a documented manual step; at Staff it is enforced (FR-ML-04).
5. **Serve.**
   - **Node chooses the version:** Node selects the serving version and sends `modelVersion` and `artifactSha256` with every scoring request.
   - **Python checks the hash:** Python loads the artifact from the read-only models volume and refuses it if the SHA-256 does not match.
   - **Status check:** Python loads only versions Node asks for, and Node asks only for APPROVED versions.
6. **Monitor.**
   - **Drift:** daily PSI per top-10 feature and for the score, computed from inference records against the training distribution (FR-ML-03). PSI 0.1 to 0.25 is a warning; above 0.25 is an alert. Neither is raised below 100 scored applications, where chance alone moves the PSI that far.
   - **Response:** alerts create a review task for the RISK_MANAGER and **never** start retraining automatically.
   - **Performance:** tracked as outcomes mature.
7. **Retire.** A replaced or withdrawn version becomes RETIRED. Its inference records keep their version for audit (NFR-AUD-01).

## Serving

- **Single scoring (synchronous):**
  - **Call:** `POST /v1/score` from the assessment job for one application.
  - **Target:** p95 under 300 ms including SHAP (NFR-PERF-03).
  - **Timeout and retry:** 2 seconds with one immediate retry ([08 API architecture](08-api-architecture.md)).
- **Batch scoring (asynchronous):** through Kafka topics `credx.scoring-requests.v1` and `credx.scoring-results.v1` ([10 Event architecture](10-event-architecture.md)). Target: 100k loans rescored in under 30 minutes (NFR-PERF-04, Staff).
- **Degraded mode:**
  - **Trigger:** Python is unavailable, the circuit breaker is open, or the model hash is rejected.
  - **Result:** the assessment completes with flag `POLICY_ONLY` and is flagged for review. The underwriter sees the badge, and no PD or model reasons.
  - **No guessing:** the assessment never retries indefinitely and never invents a score.

**Internal request and response shapes** (JSON; money as minor-unit strings; the contract files are created at SDE-2 in `contracts/intelligence/`):

| Endpoint | Request | Response |
|---|---|---|
| POST /v1/extract | multipart: `file`, plus JSON `{ organizationId, requestId, documentId, contentType }` | `{ parser, parserVersion, hasTextLayer, pageCount, rejection: null or { reason }, accounts: [{ bankCode, accountNumber }], periods: [{ periodStart, periodEnd, openingBalanceMinor, closingBalanceMinor, rows: [{ lineNo, txnDate, descriptionRaw, debitMinor, creditMinor, balanceMinor }] }], diagnostics }` |
| POST /v1/classify-transactions | `{ organizationId, requestId, rows: [{ lineNo, descriptionRaw, amountMinor, direction }] }` | `{ categorizerVersion, rows: [{ lineNo, descriptionClean, counterparty, category, categorySource, confidence }] }` |
| POST /v1/features | `{ organizationId, requestId, subject: { type, id }, cutoff, transactions: [...], application: { amountMinor, tenureMonths, productCode, proposedEmiMinor }, declaredObligationsMinor }` | `{ featureVersion, features: { ... }, featureVectorSha256, sourceMaxTimestamp }` |
| POST /v1/score | Same inputs as /v1/features, plus `{ modelName, modelVersion, artifactSha256 }` | `{ modelName, modelVersion, featureVersion, featureVectorSha256, pd, riskGrade, reasons: [{ code, contribution }], reasonDictionaryVersion, latencyMs }` (pd as a decimal string) |
| GET /v1/models | none | `{ loaded: [{ modelName, modelVersion, artifactSha256 }] }` |

Python computes features itself from raw inputs on every score call. Training and inference therefore always use the same feature code.

## Python project layout

```text
intelligence/
  pyproject.toml            # dependencies pinned; mandated libraries plus approved proposed ones only
  credx_ml/
    api/                    # HTTP endpoints: FastAPI and uvicorn (Proposed, OD-01)
    extraction/             # pdfplumber (Proposed, OD-02) and csv parsers, bank templates, reconciliation helpers
    nlp/                    # cleaning (spaCy, NLTK), EntityRuler patterns, TF-IDF categorizer, document classifier
    features/               # versioned feature definitions shared by training and inference
    models/                 # training pipelines: scikit-learn, xgboost, PyTorch (only where it wins)
    explain/                # SHAP explainers and the versioned reason dictionary
    synth/                  # synthetic data generator and its versioned configs
    monitoring/             # PSI and performance calculations
    streaming/              # Kafka consumers and producers: confluent-kafka (Proposed, OD-04), SDE-3
  tests/                    # pytest: leakage guard, reproducibility, calibration, contract tests
```

**Libraries:**
- **Mandated:** numpy, pandas, scikit-learn, xgboost, torch, shap, spacy, nltk, transformers, pytest.
- **Proposed (unused until approved):** FastAPI and uvicorn (OD-01), pdfplumber (OD-02), confluent-kafka (OD-04).
- **Never:** no database driver is installed in this project.

## Tests required by this design

| Test | Level | What it proves |
|---|---|---|
| Leakage guard | SDE-3 | A feature source dated after the cut-off fails the pipeline (NFR-ML-05) |
| Reproducibility | SDE-3 | Two runs with the same hash, commit and seed match within 1e-6 (NFR-ML-01) |
| Calibration | SDE-3 | Every registered PD version has reliability data, expected calibration error, slope and intercept (NFR-ML-08) |
| Offline and online parity | SDE-3 | Features computed by /v1/score equal those used in training for the same inputs, and their hash matches (NFR-ML-04) |
| Excluded attributes | SDE-3 | Registering a feature list with an excluded attribute is rejected (NFR-ML-10) |
| Artifact hash | SDE-3 | A tampered artifact is refused at load (FR-ML-04) |
| Degraded mode | SDE-3 | With Python stopped, an assessment completes as POLICY_ONLY and is flagged (ADR-006) |
| Drift alert | SDE-3 | A shifted synthetic batch produces PSI above 0.25, an alert and a review task, and no retraining (FR-ML-03) |

## Performance targets

| Requirement | Target | How it will be measured |
|---|---|---|
| NFR-PERF-03 | Target: single PD inference including SHAP, p95 under 300 ms | `latency_ms` in inference_records over a k6-driven SDE-3 benchmark of assessments, with hardware stated |
| NFR-PERF-04 | Target: rescore 100k loans in under 30 minutes (Staff) | Batch start and completion timestamps (first scoring request to last result committed) for a synthetic 100k-loan portfolio |

## Related ADRs

- [ADR-0006](../adr/0006-python-intelligence-service-over-http.md): Python intelligence service over HTTP
- [ADR-0009](../adr/0009-humans-decide-models-recommend.md): Humans decide, models recommend
- [ADR-0010](../adr/0010-kafka-roles-node-publishes-python-computes.md): Kafka roles: Node publishes, Python computes
