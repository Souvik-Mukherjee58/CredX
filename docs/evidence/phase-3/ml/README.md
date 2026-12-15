# ML evidence (quality run 3.1)

## Mutation testing of `intelligence/` (mutmut 3.9.0)

Run in `python:3.13.1-slim-bookworm` (mutmut does not run on Windows) with `intelligence/requirements-dev.txt`,
on 2026-12-15. Mutated: `features.py`, `woe.py`, `metrics.py` and `fairness.py`; tests
`test_features_woe.py`, `test_metrics_fairness.py` and `test_exact_values.py`.

| Run | Killed | Survived | No tests | Total | Kill rate |
|---|---|---|---|---|---|
| Before `test_exact_values.py` | 668 | 152 | 10 | 830 | 80.48 % |
| After (`mutmut-cicd-stats.json`) | 740 | 80 | 10 | 830 | 89.16 % |

`mutmut-not-killed.txt` lists the 90 mutants not killed (80 survived, 10 with no test). The CI job `ml` fails
on `main` below the floor of 0.89 in `intelligence/tools/mutation_floor.py`. The floor is only ever raised.
