# ML evidence (quality run 3.1)

## Mutation testing of `intelligence/` (mutmut 3.9.0)

Run in `python:3.13.1-slim-bookworm` (mutmut does not run on Windows) with `intelligence/requirements-dev.txt`,
on 2026-12-15. Mutated: `features.py`, `woe.py`, `metrics.py` and `fairness.py`; tests
`test_features_woe.py`, `test_metrics_fairness.py` and `test_exact_values.py`.

| Run | Killed | Survived | No tests | Total | Kill rate |
|---|---|---|---|---|---|
| Before `test_exact_values.py` (`mutmut-cicd-stats-before-exact-tests.json`) | 668 | 152 | 10 | 830 | 80.48 % |
| After (`mutmut-cicd-stats.json`) | 740 | 80 | 10 | 830 | 89.16 % |

`mutmut-not-killed.txt` lists the 90 mutants not killed (80 survived, 10 with no test). The CI job `ml` fails
on `main` below the floor of 0.89 in `intelligence/tools/mutation_floor.py`. The floor is only ever raised.

## Training runs (2026-12-15)

Both runs: `python -m credx_ml.train` from `intelligence/`, SYNTHETIC data, seed 20261215, n 20000.

| Version | Command extras | Exit | Output |
|---|---|---|---|
| 1.0.0 | `--version 1.0.0` | 2 (fairness gate failed) | `v1.0.0/metrics.json`, `v1.0.0/golden.json`, `v1.0.0/train-output.txt` |
| 1.1.0 | `--version 1.1.0 --exclude-feature history_months` | 0 | `v1.1.0/metrics.json`, `v1.1.0/train-output.txt`; golden file `apps/api/tests/fixtures/scorer-golden.json` |

The exported models are in `apps/api/models/credx-pd-scorecard/`, and their SHA-256 values are in
`apps/api/models/registry.json`. The metric tables of `docs/model-cards/0001-credx-pd-scorecard.md` are generated
from `v1.1.0/metrics.json` by `scripts/ml/card-tables.js`.
