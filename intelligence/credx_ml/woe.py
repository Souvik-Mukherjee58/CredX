"""Weight-of-evidence binning for the scorecard.

Numeric features get up to `max_bins` quantile bins on the training data; categorical features get one bin per
category. WoE uses additive smoothing so an empty class never divides by zero:
    woe = ln(((good_in_bin + 0.5) / (goods + 0.5)) / ((bad_in_bin + 0.5) / (bads + 0.5)))
A higher WoE means a lower default risk.
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass

import numpy as np
import pandas as pd

SMOOTHING = 0.5


@dataclass(frozen=True)
class Bin:
    """[lower, upper) for numeric bins (None means unbounded); `category` for categorical bins."""

    lower: float | None
    upper: float | None
    category: str | None
    woe: float
    count: int
    bad_rate: float


@dataclass(frozen=True)
class Binning:
    feature: str
    kind: str
    bins: tuple[Bin, ...]


def woe_value(good: int, bad: int, goods: int, bads: int) -> float:
    """Smoothed weight of evidence of one bin."""
    return float(np.log(((good + SMOOTHING) / (goods + SMOOTHING)) / ((bad + SMOOTHING) / (bads + SMOOTHING))))


def quantile_edges(values: pd.Series, max_bins: int) -> list[float]:
    """Inner cut points at training quantiles, unique and increasing (fewer when values repeat)."""
    qs = np.linspace(0.0, 1.0, max_bins + 1)[1:-1]
    edges = sorted({float(v) for v in np.quantile(values.to_numpy(dtype=float), qs)})
    return [e for e in edges if e > float(values.min())]


def _bin_stats(mask: np.ndarray, y: np.ndarray, totals: tuple[int, int]) -> tuple[float, int, float]:
    count = int(mask.sum())
    bad = int(y[mask].sum())
    good = count - bad
    rate = bad / count if count else 0.0
    return woe_value(good, bad, totals[0], totals[1]), count, rate


def fit_numeric(feature: str, values: pd.Series, y: pd.Series, max_bins: int = 5) -> Binning:
    edges = quantile_edges(values, max_bins)
    bounds = [None, *edges, None]
    yv = y.to_numpy(dtype=int)
    totals = (int((yv == 0).sum()), int((yv == 1).sum()))
    v = values.to_numpy(dtype=float)
    bins = []
    for lower, upper in itertools.pairwise(bounds):
        mask = np.ones_like(v, dtype=bool)
        if lower is not None:
            mask &= v >= lower
        if upper is not None:
            mask &= v < upper
        woe, count, rate = _bin_stats(mask, yv, totals)
        bins.append(Bin(lower, upper, None, woe, count, rate))
    return Binning(feature, "numeric", tuple(bins))


def fit_categorical(feature: str, values: pd.Series, y: pd.Series, categories: tuple[str, ...]) -> Binning:
    yv = y.to_numpy(dtype=int)
    totals = (int((yv == 0).sum()), int((yv == 1).sum()))
    v = values.to_numpy()
    bins = []
    for cat in categories:
        woe, count, rate = _bin_stats(v == cat, yv, totals)
        bins.append(Bin(None, None, cat, woe, count, rate))
    return Binning(feature, "categorical", tuple(bins))


def bin_index(binning: Binning, value: float | str) -> int:
    """Index of the bin a value falls into. Unknown categories fall into the last (OTHER) bin."""
    if binning.kind == "categorical":
        for i, b in enumerate(binning.bins):
            if b.category == value:
                return i
        return len(binning.bins) - 1
    x = float(value)
    for i, b in enumerate(binning.bins):
        if (b.lower is None or x >= b.lower) and (b.upper is None or x < b.upper):
            return i
    return len(binning.bins) - 1


def transform(binning: Binning, values: pd.Series) -> np.ndarray:
    """WoE of every value."""
    return np.array([binning.bins[bin_index(binning, v)].woe for v in values], dtype=float)


def information_value(binning: Binning, goods: int, bads: int) -> float:
    """Information value of a binning: sum over bins of (good share - bad share) x WoE."""
    total = 0.0
    for b in binning.bins:
        bad = round(b.bad_rate * b.count)
        good = b.count - bad
        total += ((good + SMOOTHING) / (goods + SMOOTHING) - (bad + SMOOTHING) / (bads + SMOOTHING)) * b.woe
    return total
