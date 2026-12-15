"""Model features from canonical application fields. Pure functions: the mutation-tested core of the pipeline."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

#: Bumped whenever any feature formula changes (09 "Feature definitions", change rule).
FEATURE_VERSION = "1"


@dataclass(frozen=True)
class Feature:
    """One model input: its name, whether it is numeric or categorical, and a plain-language reason text."""

    name: str
    kind: str  # "numeric" or "categorical"
    reason: str


FEATURES: tuple[Feature, ...] = (
    Feature("dti", "numeric", "Debt-to-income ratio"),
    Feature("utilization", "numeric", "Revolving credit utilization"),
    Feature("delinquencies_24m", "numeric", "Delinquencies in the last 24 months"),
    Feature("inquiries_6m", "numeric", "Credit inquiries in the last 6 months"),
    Feature("history_months", "numeric", "Length of credit history"),
    Feature("log_income", "numeric", "Monthly income"),
    Feature("employment_type", "categorical", "Employment type"),
)

FEATURE_NAMES: tuple[str, ...] = tuple(f.name for f in FEATURES)
EMPLOYMENT_TYPES: tuple[str, ...] = ("SALARIED", "SELF_EMPLOYED", "OTHER")


def clip_ratio(values: pd.Series, upper: float) -> pd.Series:
    """Ratios below 0 become 0 and above `upper` become `upper`; missing stays missing."""
    return values.clip(lower=0.0, upper=upper)


def normalize_employment(values: pd.Series) -> pd.Series:
    """Upper-cases employment text; anything outside the known set becomes OTHER."""
    upper = values.astype(str).str.strip().str.upper()
    return upper.where(upper.isin(EMPLOYMENT_TYPES), "OTHER")


def log_income(income: pd.Series) -> pd.Series:
    """Natural log of monthly income, floored at 1 so zero or negative incomes do not produce -inf."""
    return pd.Series(np.log(np.maximum(income.to_numpy(dtype=float), 1.0)), index=income.index)


def select(exclude: tuple[str, ...]) -> tuple[Feature, ...]:
    """FEATURES without the excluded names (a remediation option of 09 "Fairness evaluation")."""
    unknown = set(exclude) - set(FEATURE_NAMES)
    if unknown:
        raise ValueError(f"unknown features: {', '.join(sorted(unknown))}")
    return tuple(f for f in FEATURES if f.name not in exclude)


def build(df: pd.DataFrame) -> pd.DataFrame:
    """The model frame, one column per FEATURES entry, in FEATURES order."""
    out = pd.DataFrame(index=df.index)
    out["dti"] = clip_ratio(df["dti"], 5.0)
    out["utilization"] = clip_ratio(df["utilization"], 1.5)
    out["delinquencies_24m"] = df["delinquencies_24m"].clip(lower=0)
    out["inquiries_6m"] = df["inquiries_6m"].clip(lower=0)
    out["history_months"] = df["history_months"].clip(lower=0)
    out["log_income"] = log_income(df["monthly_income"])
    out["employment_type"] = normalize_employment(df["employment_type"])
    return out[list(FEATURE_NAMES)]
