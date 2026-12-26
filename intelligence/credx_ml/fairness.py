"""Fairness across SYNTHETIC protected attributes (09 ML architecture, "Fairness evaluation").

Protected attributes are never model inputs. For each attribute:
- adverse impact ratio (AIR): each group's approval-recommendation rate / the most favoured group's rate;
- equal-opportunity difference (EOD): the largest gap in true-positive rate (good borrowers recommended for
  approval) between any group and the reference (largest) group;
- proxy analysis: mutual information between each model feature and the attribute (NFR-ML-10).
Documented limits (model card "Fairness"): minimum AIR 0.80 (the four-fifths rule), maximum |EOD| 0.10.
CredX reports what was measured; it never claims a model is fair.

Inputs (R3-F-03, SDE-3 hardening task 7): group values are compared as one canonical label, so 1, 1.0, "1" and " 1 " are
one group and booleans read true/false. An attribute the gate cannot judge is refused with FairnessInputError, never
passed vacuously: a missing value (None, NaN, empty), rows that do not match the outcomes, or fewer than two groups.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.feature_selection import mutual_info_classif

LIMITS: dict[str, float] = {"adverseImpactRatioMin": 0.80, "equalOpportunityDifferenceMax": 0.10}


# Text that spreadsheets and CSV exports use for an empty cell: a missing value, never a group.
MISSING_MARKERS = frozenset({"", "nan", "none", "null", "na", "n/a"})
NUMBER = re.compile(r"[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?")


class FairnessInputError(ValueError):
    """A protected attribute the fairness gate cannot judge; the gate fails rather than pass it."""


def label(value: object) -> str | None:
    """The canonical group label of one value, or None when it is missing."""
    if value is None or value is pd.NA:
        return None
    if isinstance(value, bool | np.bool_):
        return "true" if value else "false"
    if isinstance(value, int | np.integer):
        return str(int(value))
    if isinstance(value, float | np.floating):
        number = float(value)
        if np.isnan(number):
            return None
        return str(int(number)) if number.is_integer() else repr(number)
    text = str(value).strip()
    if text.lower() in MISSING_MARKERS:
        return None
    return label(float(text)) if _is_number(text) else text


def _is_number(text: str) -> bool:
    """A finite decimal such as 1, -2.50 or 1e3 (never inf or nan, which float() would also accept)."""
    return NUMBER.fullmatch(text) is not None


def labels(attribute: str, groups: np.ndarray, rows: int) -> np.ndarray:
    """Canonical labels of an attribute aligned with `rows` outcomes, or FairnessInputError."""
    if len(groups) != rows:
        raise FairnessInputError(f"{attribute}: {len(groups)} attribute rows do not match {rows} outcome rows")
    out = [label(v) for v in groups]
    if any(v is None for v in out):
        raise FairnessInputError(f"{attribute}: missing values")
    if len(set(out)) < 2:
        raise FairnessInputError(f"{attribute}: needs at least two groups to compare")
    return np.array(out)


@dataclass(frozen=True)
class GroupRates:
    count: int
    approval_rate: float
    tpr_good: float


@dataclass(frozen=True)
class AttributeReport:
    attribute: str
    groups: dict[str, GroupRates]
    reference: str
    adverse_impact_ratio: float
    equal_opportunity_difference: float

    @property
    def within_limits(self) -> bool:
        return (
            self.adverse_impact_ratio >= LIMITS["adverseImpactRatioMin"]
            and abs(self.equal_opportunity_difference) <= LIMITS["equalOpportunityDifferenceMax"]
        )

    def to_json(self) -> dict[str, object]:
        return {
            "groups": {
                g: {"count": r.count, "approvalRate": r.approval_rate, "truePositiveRateGood": r.tpr_good}
                for g, r in self.groups.items()
            },
            "reference": self.reference,
            "adverseImpactRatio": self.adverse_impact_ratio,
            "equalOpportunityDifference": self.equal_opportunity_difference,
            "withinLimits": self.within_limits,
        }


def group_rates(y: np.ndarray, approve: np.ndarray) -> GroupRates:
    goods = max(int(np.sum(y == 0)), 1)
    return GroupRates(
        count=len(y),
        approval_rate=float(np.mean(approve)) if len(y) else 0.0,
        tpr_good=float(np.sum(approve & (y == 0)) / goods),
    )


def attribute_report(attribute: str, y: np.ndarray, approve: np.ndarray, groups: np.ndarray) -> AttributeReport:
    groups = labels(attribute, groups, len(y))
    names = sorted({str(v) for v in groups})
    per_group = {g: group_rates(y[groups == g], approve[groups == g]) for g in names}
    reference = max(names, key=lambda g: (per_group[g].count, g))
    best = max(r.approval_rate for r in per_group.values())
    air = min(r.approval_rate for r in per_group.values()) / best if best > 0 else 1.0
    ref_tpr = per_group[reference].tpr_good
    eod = max((r.tpr_good - ref_tpr for r in per_group.values()), key=abs)
    return AttributeReport(attribute, per_group, reference, air, eod)


def proxies(features: pd.DataFrame, attribute: np.ndarray, seed: int) -> list[dict[str, object]]:
    """Mutual information (nats) between each numeric model feature and the attribute, highest first."""
    numeric = features.select_dtypes("number")
    mi = mutual_info_classif(numeric.to_numpy(dtype=float), attribute, random_state=seed)
    pairs = sorted(zip(numeric.columns, mi, strict=True), key=lambda p: (-p[1], str(p[0])))
    return [{"feature": str(name), "mutualInformation": float(value)} for name, value in pairs]


def report(
    y: np.ndarray, pd_values: np.ndarray, protected: pd.DataFrame, threshold: float, features: pd.DataFrame, seed: int
) -> dict[str, object]:
    """Per-attribute AIR, EOD and proxies, and whether every attribute is within the limits."""
    approve = pd_values < threshold
    attributes = {}
    for name in protected.columns:
        values = labels(str(name), protected[name].to_numpy(), len(y))
        rep = attribute_report(str(name), y, approve, values)
        attributes[str(name)] = {**rep.to_json(), "proxies": proxies(features, values, seed)}
    within = all(bool(a["withinLimits"]) for a in attributes.values())
    return {"attributes": attributes, "limits": LIMITS, "withinLimits": within}
