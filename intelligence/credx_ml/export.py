"""Versioned JSON export of the scorecard and the golden file the Node scorer must reproduce to 1e-9."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

from credx_ml.features import FEATURE_VERSION
from credx_ml.reasons import REASON_DICTIONARY_VERSION, reason_for
from credx_ml.scorecard import (
    BASE_ODDS,
    BASE_SCORE,
    FACTOR,
    OFFSET,
    PDO,
    Scorecard,
    base_points,
    bin_points,
    reason_codes,
    score_row,
)

SCHEMA_VERSION = 1


def _num(v: float | None) -> float | None:
    return None if v is None else float(v)


def model_document(card: Scorecard, meta: dict[str, object]) -> dict[str, object]:
    features = []
    for f, b, coef in zip(card.features, card.binnings, card.coefficients, strict=True):
        bins = [
            {
                "lower": _num(bin_.lower),
                "upper": _num(bin_.upper),
                "category": bin_.category,
                "woe": bin_.woe,
                "points": bin_points(coef, bin_.woe),
                "trainCount": bin_.count,
            }
            for bin_ in b.bins
        ]
        reason = reason_for(f.name)
        features.append(
            {
                "name": f.name,
                "kind": f.kind,
                "reason": reason["code"],
                "reasonText": reason["text"],
                "coefficient": coef,
                "bins": bins,
            }
        )
    return {
        "schemaVersion": SCHEMA_VERSION,
        **meta,
        "featureVersion": FEATURE_VERSION,
        "reasonDictionaryVersion": REASON_DICTIONARY_VERSION,
        "scaling": {"pdo": PDO, "baseScore": BASE_SCORE, "baseOdds": BASE_ODDS, "factor": FACTOR, "offset": OFFSET},
        "intercept": card.intercept,
        "basePoints": base_points(card),
        "features": features,
    }


def write_json(path: Path, doc: object) -> str:
    """Writes stable JSON (sorted keys, exact float repr) and returns its SHA-256."""
    text = json.dumps(doc, indent=2, sort_keys=True, allow_nan=False) + "\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode("utf-8"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def golden_cases(card: Scorecard, x: pd.DataFrame, n: int) -> list[dict[str, object]]:
    """The first n rows of x with the Python PD, logit, score and reason codes."""
    cases = []
    x = x[[f.name for f in card.features]]
    for values in x.head(n).to_numpy(dtype=object):
        row: dict[str, float | str] = {
            name: (str(v) if isinstance(v, str) else float(v)) for name, v in zip(x.columns, values, strict=True)
        }
        r = score_row(card, row)
        reasons = [reason_for(name)["code"] for name in reason_codes(card, r.points)]
        cases.append({"input": row, "pd": r.pd, "logit": r.logit, "score": r.score, "reasons": reasons})
    return cases


def data_sha256(df: pd.DataFrame) -> str:
    """Content hash of the training frame (row hashes in order), recorded in the model and the registry."""
    hashes = pd.util.hash_pandas_object(df, index=False).to_numpy(dtype=np.uint64)
    return hashlib.sha256(hashes.tobytes()).hexdigest()


#: Raw fields the feature transform reads, in the units the Node API sees them (income in major units).
RAW_FEATURE_FIELDS = (
    "dti",
    "utilization",
    "delinquencies_24m",
    "inquiries_6m",
    "history_months",
    "monthly_income",
    "employment_type",
)


def feature_cases(raw: pd.DataFrame, built: pd.DataFrame, n: int) -> list[dict[str, object]]:
    """The first n rows: raw fields and the features `features.build` made from them (Node parity, G3-F-01)."""
    cases: list[dict[str, object]] = []
    for i in range(min(n, len(raw))):
        r = raw.iloc[i]
        b = built.iloc[i]
        cases.append(
            {
                "raw": {k: (str(r[k]) if k == "employment_type" else float(r[k])) for k in RAW_FEATURE_FIELDS},
                "features": {k: (str(b[k]) if k == "employment_type" else float(b[k])) for k in built.columns},
            }
        )
    return cases
