"""Validation metrics: AUC, KS, Brier, calibration, PSI and the cost-based decision threshold."""

from __future__ import annotations

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

PSI_EPSILON = 1e-6


def auc(y: np.ndarray, p: np.ndarray) -> float:
    return float(roc_auc_score(y, p))


def ks(y: np.ndarray, p: np.ndarray) -> float:
    """Kolmogorov-Smirnov: the largest gap between the PD distributions of bads and goods."""
    order = np.argsort(p, kind="stable")
    ys = y[order]
    bads = max(int(ys.sum()), 1)
    goods = max(int(len(ys) - ys.sum()), 1)
    cum_bad = np.cumsum(ys) / bads
    cum_good = np.cumsum(1 - ys) / goods
    return float(np.max(np.abs(cum_bad - cum_good)))


def brier(y: np.ndarray, p: np.ndarray) -> float:
    return float(brier_score_loss(y, p))


def calibration(y: np.ndarray, p: np.ndarray, bins: int = 10) -> list[dict[str, float]]:
    """Equal-count bins of predicted PD: mean predicted versus observed default rate (the calibration curve)."""
    order = np.argsort(p, kind="stable")
    out = []
    for chunk in np.array_split(order, bins):
        if len(chunk) == 0:
            continue
        out.append(
            {
                "meanPredicted": float(p[chunk].mean()),
                "observedRate": float(y[chunk].mean()),
                "count": float(len(chunk)),
            }
        )
    return out


def psi(expected: np.ndarray, actual: np.ndarray, bins: int = 10) -> float:
    """Population stability index of `actual` against `expected`, on deciles of `expected`."""
    edges = np.unique(np.quantile(expected, np.linspace(0.0, 1.0, bins + 1)[1:-1]))
    e = np.bincount(np.searchsorted(edges, expected, side="right"), minlength=len(edges) + 1) / len(expected)
    a = np.bincount(np.searchsorted(edges, actual, side="right"), minlength=len(edges) + 1) / len(actual)
    e = np.maximum(e, PSI_EPSILON)
    a = np.maximum(a, PSI_EPSILON)
    return float(np.sum((a - e) * np.log(a / e)))


def expected_cost(y: np.ndarray, p: np.ndarray, threshold: float, costs: dict[str, float]) -> float:
    """Mean cost per application when approving PD < threshold: approved bads cost `approveBad`, declined goods
    cost `declineGood` (both in units of the loan amount)."""
    approve = p < threshold
    approved_bad = int(np.sum(approve & (y == 1)))
    declined_good = int(np.sum(~approve & (y == 0)))
    return (approved_bad * costs["approveBad"] + declined_good * costs["declineGood"]) / len(y)


def best_threshold(y: np.ndarray, p: np.ndarray, costs: dict[str, float]) -> dict[str, float]:
    """The PD threshold (grid 0.01 to 0.60) with the lowest expected cost; ties go to the lower threshold."""
    grid = np.round(np.arange(0.01, 0.601, 0.01), 2)
    results = [(expected_cost(y, p, float(t), costs), float(t)) for t in grid]
    cost, threshold = min(results, key=lambda r: (r[0], r[1]))
    return {"threshold": threshold, "expectedCost": cost, "approvalRate": float(np.mean(p < threshold))}


def pr_auc(y: np.ndarray, p: np.ndarray) -> float:
    """Area under the precision-recall curve (average precision); compare with the base rate."""
    return float(average_precision_score(y, p))


def calibration_slope_intercept(y: np.ndarray, p: np.ndarray) -> dict[str, float]:
    """Logistic regression of the outcome on logit(PD), unpenalized: slope 1 and intercept 0 are ideal."""
    clipped = np.clip(p, 1e-12, 1 - 1e-12)
    logit = np.log(clipped / (1 - clipped)).reshape(-1, 1)
    model = LogisticRegression(C=np.inf, max_iter=1000)
    model.fit(logit, y)
    return {"slope": float(model.coef_[0][0]), "intercept": float(model.intercept_[0])}


def expected_calibration_error(y: np.ndarray, p: np.ndarray, bins: int = 10) -> float:
    """Count-weighted mean |observed - predicted| over equal-frequency bins."""
    total = 0.0
    for b in calibration(y, p, bins):
        total += b["count"] * abs(b["observedRate"] - b["meanPredicted"])
    return total / len(y)


def bootstrap_ci(y: np.ndarray, p: np.ndarray, seed: int, resamples: int = 1000) -> dict[str, dict[str, float]]:
    """95% percentile intervals of AUC, KS and Brier from bootstrap resamples of the test set."""
    rng = np.random.default_rng(seed)
    draws: dict[str, list[float]] = {"auc": [], "ks": [], "brier": []}
    n = len(y)
    for _ in range(resamples):
        idx = rng.integers(0, n, n)
        ys, ps = y[idx], p[idx]
        if ys.min() == ys.max():
            continue
        draws["auc"].append(auc(ys, ps))
        draws["ks"].append(ks(ys, ps))
        draws["brier"].append(brier(ys, ps))
    return {k: {"low": float(np.percentile(v, 2.5)), "high": float(np.percentile(v, 97.5))} for k, v in draws.items()}


RISK_BANDS: tuple[tuple[str, float], ...] = (("A", 0.05), ("B", 0.10), ("C", 0.20), ("D", 0.35), ("E", 1.01))


def risk_bands(y: np.ndarray, p: np.ndarray) -> list[dict[str, object]]:
    """Count, mean PD and observed default rate per PD band (A best to E worst)."""
    out: list[dict[str, object]] = []
    lower = 0.0
    for band, upper in RISK_BANDS:
        mask = (p >= lower) & (p < upper)
        count = int(mask.sum())
        out.append(
            {
                "band": band,
                "pdRange": [lower, min(upper, 1.0)],
                "count": count,
                "meanPd": float(p[mask].mean()) if count else None,
                "defaultRate": float(y[mask].mean()) if count else None,
            }
        )
        lower = upper
    return out
