"""Training pipeline: data, out-of-time and walk-forward validation, scorecard and challenger, cost threshold,
fairness gate, export. Every number it reports is written to the metrics JSON.

Usage (from intelligence/): python -m credx_ml.train --out ../docs/evidence/phase-3/ml
    --model-dir ../apps/api/models --golden ../apps/api/tests/fixtures/scorer-golden.json
    [--csv data.csv --column-map map.json [--protected protected.csv]] [--n 20000] [--seed 20261215]
Exit code 2 when the fairness gate fails.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

from credx_ml import fairness, metrics
from credx_ml.dataset import load
from credx_ml.export import data_sha256, feature_cases, golden_cases, model_document, write_json
from credx_ml.features import EMPLOYMENT_TYPES, FEATURE_VERSION, Feature, build, select
from credx_ml.scorecard import Scorecard, fit, predict_pd

MODEL_NAME = "credx-pd-scorecard"
MODEL_VERSION = "1.0.0"
#: Cost matrix in units of the loan amount: approving a defaulter loses LGD 60%; declining a good borrower loses
#: the expected margin over the loan's life, 8%. Assumptions, stated in the model card.
COSTS: dict[str, float] = {"approveBad": 0.60, "declineGood": 0.08}


def _numeric(x: pd.DataFrame) -> np.ndarray:
    """Challenger input: the same features with employment as an ordinal code."""
    codes = x["employment_type"].map({e: i for i, e in enumerate(EMPLOYMENT_TYPES)}).to_numpy(dtype=float)
    columns = [codes if n == "employment_type" else x[n].to_numpy(dtype=float) for n in x.columns]
    return np.column_stack(columns)


def _challenger(x: pd.DataFrame, y: pd.Series, seed: int) -> HistGradientBoostingClassifier:
    model = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.05, max_leaf_nodes=15, random_state=seed)
    model.fit(_numeric(x), y.to_numpy(dtype=int))
    return model


def summary(y: np.ndarray, p: np.ndarray, seed: int) -> dict[str, object]:
    """Every evaluation-protocol metric of 09 for one model on one window."""
    auc = metrics.auc(y, p)
    return {
        "count": len(y),
        "defaultRate": float(y.mean()),
        "auc": auc,
        "gini": 2 * auc - 1,
        "ks": metrics.ks(y, p),
        "prAuc": metrics.pr_auc(y, p),
        "brier": metrics.brier(y, p),
        "calibration": metrics.calibration_slope_intercept(y, p),
        "expectedCalibrationError": metrics.expected_calibration_error(y, p),
        "reliability": metrics.calibration(y, p),
        "riskBands": metrics.risk_bands(y, p),
        "bootstrap95": metrics.bootstrap_ci(y, p, seed),
    }


def split_months(months: pd.Series) -> tuple[int, int]:
    """(validation start, out-of-time start): the last quarter of months is out of time, the eighth before it
    chooses the threshold. For the 24-month SYNTHETIC data this is 15 and 18."""
    lo, hi = int(months.min()), int(months.max()) + 1
    span = hi - lo
    return lo + round(span * 0.625), lo + round(span * 0.75)


def walk_forward(
    df: pd.DataFrame, x: pd.DataFrame, seed: int, features: tuple[Feature, ...]
) -> list[dict[str, object]]:
    """Rolling origin: train on months before k, test on months k to k+2, for k every 3 months."""
    folds: list[dict[str, object]] = []
    months = df["application_month"]
    lo, hi = int(months.min()), int(months.max()) + 1
    for k in range(lo + (hi - lo) // 2, hi - 2, 3):
        tr, te = months < k, (months >= k) & (months < k + 3)
        y_tr, y_te = df.loc[tr, "defaulted"], df.loc[te, "defaulted"].to_numpy(dtype=int)
        card = fit(x[tr], y_tr, seed, features)
        gbm = _challenger(x[tr], y_tr, seed)
        folds.append(
            {
                "trainBeforeMonth": k,
                "testMonths": [k, k + 2],
                "scorecardAuc": metrics.auc(y_te, predict_pd(card, x[te])),
                "challengerAuc": metrics.auc(y_te, gbm.predict_proba(_numeric(x[te]))[:, 1]),
            }
        )
    return folds


def stability(
    x: pd.DataFrame, masks: tuple[pd.Series, pd.Series], scores: tuple[np.ndarray, np.ndarray]
) -> dict[str, float]:
    """PSI between the training and out-of-time windows, per numeric feature and for the PD."""
    tr, oot = masks
    out = {
        n: metrics.psi(x.loc[tr, n].to_numpy(dtype=float), x.loc[oot, n].to_numpy(dtype=float))
        for n in x.columns
        if n != "employment_type"
    }
    out["pd"] = metrics.psi(scores[0], scores[1])
    return out


def run(
    df: pd.DataFrame,
    protected: pd.DataFrame | None,
    seed: int,
    source: dict[str, object],
    exclude: tuple[str, ...] = (),
) -> tuple[dict[str, object], Scorecard, pd.DataFrame]:
    chosen = select(exclude)
    x = build(df)[[f.name for f in chosen]]
    val_from, oot_from = split_months(df["application_month"])
    months, y = df["application_month"], df["defaulted"]
    tr, va, oot = months < val_from, (months >= val_from) & (months < oot_from), months >= oot_from
    card = fit(x[tr], y[tr], seed, chosen)
    gbm = _challenger(x[tr], y[tr], seed)
    threshold = metrics.best_threshold(y[va].to_numpy(dtype=int), predict_pd(card, x[va]), COSTS)
    y_oot, p_oot, p_tr = y[oot].to_numpy(dtype=int), predict_pd(card, x[oot]), predict_pd(card, x[tr])
    fair = None
    if protected is not None:
        fair = fairness.report(y_oot, p_oot, protected[oot.to_numpy()], threshold["threshold"], x[oot], seed)
    report: dict[str, object] = {
        "label": "SYNTHETIC" if source.get("source") == "synthetic" else "EXTERNAL",
        "source": source,
        "featureVersion": FEATURE_VERSION,
        "splits": {
            "trainMonthsBefore": val_from,
            "validationMonths": [val_from, oot_from - 1],
            "outOfTimeFrom": oot_from,
        },
        "counts": {"train": int(tr.sum()), "validation": int(va.sum()), "outOfTime": int(oot.sum())},
        "scorecard": {
            "outOfTime": summary(y_oot, p_oot, seed),
            "train": summary(y[tr].to_numpy(dtype=int), p_tr, seed),
        },
        "challenger": {"outOfTime": summary(y_oot, gbm.predict_proba(_numeric(x[oot]))[:, 1], seed)},
        "walkForward": walk_forward(df, x, seed, chosen),
        "excludedFeatures": list(exclude),
        "costs": COSTS,
        "threshold": threshold,
        "psiTrainVsOutOfTime": stability(x, (tr, oot), (p_tr, p_oot)),
        "fairness": fair,
    }
    return report, card, x[oot]


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--model-dir", type=Path, required=True)
    ap.add_argument("--golden", type=Path, required=True)
    ap.add_argument("--csv", type=Path)
    ap.add_argument("--column-map", type=Path)
    ap.add_argument("--protected", type=Path)
    ap.add_argument("--feature-golden", type=Path, help="raw-to-feature cases for the Node parity test")
    ap.add_argument("--n", type=int, default=20000)
    ap.add_argument("--seed", type=int, default=20261215)
    ap.add_argument("--version", default=MODEL_VERSION)
    ap.add_argument("--exclude-feature", action="append", default=[], help="remediation: drop a proxy feature")
    args = ap.parse_args(argv)
    version = str(args.version)
    df, protected = load(args.csv, args.column_map, args.protected, (args.n, args.seed))
    if protected is None or protected.shape[1] == 0:
        # The fairness gate is not optional (09 "Fairness evaluation", G3-F-02, R2-F-08): no protected attributes,
        # or a file with no attribute columns, means no model.
        print("FAIL: the fairness gate needs protected attributes (--protected with --csv)", file=sys.stderr)
        return 2
    source: dict[str, object] = (
        {"source": "synthetic", "n": args.n, "seed": args.seed}
        if args.csv is None
        else {"source": "csv", "file": args.csv.name}
    )
    source["dataSha256"] = data_sha256(df)
    try:
        report, card, oot = run(df, protected, args.seed, source, tuple(args.exclude_feature))
    except fairness.FairnessInputError as err:
        # An attribute the gate cannot judge fails the gate (task 7): no model is written.
        print(f"FAIL: the fairness gate cannot judge a protected attribute: {err}", file=sys.stderr)
        return 2
    threshold = report["threshold"]
    meta = {
        "name": MODEL_NAME,
        "version": version,
        "label": report["label"],
        "threshold": threshold["threshold"] if isinstance(threshold, dict) else None,
        "trainedOn": source,
    }
    model_sha = write_json(args.model_dir / MODEL_NAME / f"{version}.json", model_document(card, meta))
    report["model"] = {"file": f"{MODEL_NAME}/{version}.json", "sha256": model_sha}
    write_json(args.out / "metrics.json", report)
    golden = {
        "model": f"{MODEL_NAME}/{version}.json",
        "modelSha256": model_sha,
        "cases": golden_cases(card, oot, 200),
    }
    write_json(args.golden, golden)
    if args.feature_golden is not None:
        write_json(args.feature_golden, {"featureVersion": FEATURE_VERSION, "cases": feature_cases(df, build(df), 200)})
    fair = report["fairness"]
    if isinstance(fair, dict) and not fair["withinLimits"]:
        print("FAIL: fairness gaps exceed the documented limits", file=sys.stderr)
        return 2
    print(f"model {MODEL_NAME} {version} sha256 {model_sha}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
