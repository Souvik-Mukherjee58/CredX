"""Training data input. The pipeline reads the SYNTHETIC generator by default, or any CSV through a column map,
so a public dataset (Lending Club, Home Credit, German Credit) can be used without code changes: write a map
file naming which CSV column feeds each canonical field, and pass --csv and --column-map to train.py.
"""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from credx_ml.synthetic import generate, generate_protected

#: Canonical fields the features need, with their pandas dtype kind.
REQUIRED: dict[str, str] = {
    "application_month": "number",
    "monthly_income": "number",
    "monthly_obligations": "number",
    "employment_type": "text",
    "emi": "number",
    "history_months": "number",
    "delinquencies_24m": "number",
    "utilization": "number",
    "inquiries_6m": "number",
    "defaulted": "number",
}
#: Optional fields. Protected attributes are never here: they come in a separate file (or, for SYNTHETIC data,
#: from generate_protected) and are joined to predictions only, never to features.
OPTIONAL = ("applicant_id", "record_label")


class DatasetError(ValueError):
    """The input does not have the canonical fields the pipeline needs."""


def load_csv(path: Path, column_map: dict[str, str]) -> pd.DataFrame:
    """Reads a CSV and renames its columns to canonical names using `column_map` (canonical -> source)."""
    raw = pd.read_csv(path)
    missing_sources = [src for src in column_map.values() if src not in raw.columns]
    if missing_sources:
        raise DatasetError(f"columns not in the CSV: {', '.join(missing_sources)}")
    renamed = raw.rename(columns={src: canon for canon, src in column_map.items()})
    return validate(renamed)


def validate(df: pd.DataFrame) -> pd.DataFrame:
    """Checks canonical fields and types, derives DTI, and returns a copy with only the known columns."""
    missing = [name for name in REQUIRED if name not in df.columns]
    if missing:
        raise DatasetError(f"missing canonical fields: {', '.join(missing)}")
    for name, kind in REQUIRED.items():
        is_number = pd.api.types.is_numeric_dtype(df[name])
        if (kind == "number") != is_number:
            raise DatasetError(f"field {name} must be {kind}")
    if not set(df["defaulted"].unique()) <= {0, 1}:
        raise DatasetError("defaulted must be 0 or 1")
    out = df[[*REQUIRED, *[c for c in OPTIONAL if c in df.columns]]].copy()
    out["dti"] = (out["monthly_obligations"] + out["emi"]) / out["monthly_income"]
    return out


def load_protected(path: Path | None, df: pd.DataFrame) -> pd.DataFrame | None:
    """Protected attributes from their own CSV (applicant_id plus one column per attribute), aligned with df."""
    if path is None:
        return None
    if "applicant_id" not in df.columns:
        raise DatasetError("--protected needs an applicant_id column in the training CSV")
    protected = pd.read_csv(path)
    if "applicant_id" not in protected.columns:
        raise DatasetError("the protected-attributes CSV needs an applicant_id column")
    aligned = df[["applicant_id"]].merge(protected, on="applicant_id", how="left", validate="one_to_one")
    return aligned.drop(columns=["applicant_id"])


def load(
    csv: Path | None, column_map: Path | None, protected: Path | None, synthetic: tuple[int, int]
) -> tuple[pd.DataFrame, pd.DataFrame | None]:
    """The training frame and its protected attributes: the CSV files when given, otherwise SYNTHETIC data."""
    if csv is None:
        raw = generate(*synthetic)
        attrs = generate_protected(raw, synthetic[1]).drop(columns=["applicant_id"])
        return validate(raw), attrs
    if column_map is None:
        raise DatasetError("--column-map is required with --csv")
    mapping = json.loads(column_map.read_text(encoding="utf-8"))
    if not isinstance(mapping, dict) or not all(isinstance(v, str) for v in mapping.values()):
        raise DatasetError("the column map must be a JSON object of canonical name to CSV column")
    df = load_csv(csv, {str(k): str(v) for k, v in mapping.items()})
    return df, load_protected(protected, df)
