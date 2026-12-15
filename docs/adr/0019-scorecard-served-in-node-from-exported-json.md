# ADR-0019: Scorecard served in Node from exported JSON

## Status

Proposed (quality run of 2026-12-15; needs owner acceptance, see DECISIONS-PENDING item 19). Deviates from the serving part of [ADR-0006](0006-python-intelligence-service-over-http.md) for the baseline scorecard only.

## Date

2026-12-15

## Context

ADR-0006 and 09 "Serving" put PD scoring in a Python HTTP service. That service is not built. The baseline scorecard (ADR-0018) is a table of bins, weights of evidence and coefficients, and 09's model catalogue already places a points scorecard in Node. The quality run asks that the API score with no Python at runtime.

## Decision

Export the scorecard as versioned JSON (`apps/api/models/<name>/<version>.json`) and score it in the API (`apps/api/src/modules/scoring/`). A registry file names the active, previous and shadow versions with each file's SHA-256. The API verifies every hash at start-up and refuses a mismatched or unlisted model: the process still starts, serves no model and logs the refusal. Only an APPROVED version may serve; a CANDIDATE may run in shadow, where its result is stored but never returned or used. Rollback makes the previous version active again (`apps/api/scripts/models.js`, dry run by default). When no version is active, the model was refused, or the scorer exceeds its time budget (`SCORE_BUDGET_MS`, 200 ms), the result is the degraded mode of 09: recommendation REFER with flag POLICY_ONLY plus NO_ACTIVE_MODEL, MODEL_INTEGRITY or SCORER_TIMEOUT, and no PD or model reasons. Drift (PSI per feature against the training bin counts) is served per tenant at `GET /models/drift` and as the platform gauge `credx_model_feature_psi`. A golden file written by the Python pipeline checks that the Node scorer reproduces Python's PD, logit and score within 1e-9 and the same reason codes.

## Alternatives considered

- Build the Python service now: a larger change than the run can deliver, and not needed for a linear scorecard.
- Port the Python model with a general model-exchange format: adds a dependency for a model that is a lookup table.

## Advantages

No extra service to run or monitor; scoring latency is microseconds; parity is proven by a test, not assumed.

## Disadvantages

Two implementations of the scoring formula (Python for training, Node for serving) must stay in step; the golden-file test is the guard.

## Risks

A future non-linear model cannot be served this way. Detection: the model document has `schemaVersion` 1; the registry refuses any other (`ModelDocument` in `scorer.js`).

## Consequences

The Python service of ADR-0006 remains the plan for transaction features and tree models. Model approval stays a human step (ADR-0009): the registry ships with no APPROVED version until the owner approves one.

## Related requirements

FR-ML-01, FR-ML-02, FR-ML-04, NFR-ML-04, FR-ASM-02

## Related open decisions

OD-01
