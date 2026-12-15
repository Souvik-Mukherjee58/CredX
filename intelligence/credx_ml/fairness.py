"""Fairness across SYNTHETIC protected attributes (09 ML architecture, "Fairness evaluation").

Protected attributes are never model inputs. For each attribute:
- adverse impact ratio (AIR): each group's approval-recommendation rate / the most favoured group's rate;
- equal-opportunity difference (EOD): the largest gap in true-positive rate (good borrowers recommended for
  approval) between any group and the reference (largest) group;
- proxy analysis: mutual information between each model feature and the attribute (NFR-ML-10).
Documented limits (model card "Fairness"): minimum AIR 0.80 (the four-fifths rule), maximum |EOD| 0.10.
CredX reports what was measured; it never claims a model is fair.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.feature_selection import mutual_info_classif

LIMITS: dict[str, float] = {"adverseImpactRatioMin": 0.80, "equalOpportunityDifferenceMax": 0.10}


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
        values = protected[name].to_numpy()
        rep = attribute_report(str(name), y, approve, values)
        attributes[str(name)] = {**rep.to_json(), "proxies": proxies(features, values, seed)}
    within = all(bool(a["withinLimits"]) for a in attributes.values())
    return {"attributes": attributes, "limits": LIMITS, "withinLimits": within}
