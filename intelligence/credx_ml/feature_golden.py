"""Writes the feature golden file the Node parity test reads (apps/api/tests/fixtures/feature-golden.json, G3-F-01).

200 rows of the seeded SYNTHETIC training data, plus 5 edge rows built here (zero and tiny incomes, negative counts,
ratios over the clip, unknown and badly cased employment), all run through `features.build`.
Usage (from intelligence/): python -m credx_ml.feature_golden ../apps/api/tests/fixtures/feature-golden.json
"""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

from credx_ml.dataset import load, validate
from credx_ml.export import feature_cases, write_json
from credx_ml.features import FEATURE_VERSION, build

SEED = 20261215
ROWS = 20000


def edge_rows() -> pd.DataFrame:
    """Five hand-picked rows at the edges of every feature formula."""
    edge = validate(
        pd.DataFrame(
            {
                "application_month": [0] * 5,
                "monthly_income": [0.0, 50.0, 1000.0, 250000.0, 0.5],
                "monthly_obligations": [0.0, 400.0, 0.0, 10000.0, 0.0],
                "emi": [0.0, 100.0, 0.0, 5000.0, 1.0],
                "employment_type": ["RETIRED", " salaried ", "Self_Employed", "UNEMPLOYED", "OTHER"],
                "history_months": [0.0, -3.0, 600.0, 12.0, 1.0],
                "delinquencies_24m": [0.0, -1.0, 9.0, 2.0, 0.0],
                "utilization": [0.0, 2.7, -0.2, 1.5, 0.9999],
                "inquiries_6m": [0.0, -2.0, 30.0, 1.0, 0.0],
                "defaulted": [0] * 5,
            }
        )
    )
    edge["dti"] = edge["dti"].fillna(0.0).replace([float("inf")], 99.0)
    return edge


def main(argv: list[str]) -> int:
    df, _ = load(None, None, None, (ROWS, SEED))
    edge = edge_rows()
    cases = feature_cases(df, build(df), 200) + feature_cases(edge, build(edge), 5)
    sha = write_json(Path(argv[0]), {"featureVersion": FEATURE_VERSION, "cases": cases})
    print("feature golden sha256", sha, "cases", len(cases))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
