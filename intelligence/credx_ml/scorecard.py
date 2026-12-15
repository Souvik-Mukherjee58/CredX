"""Logistic-regression scorecard on WoE features (the baseline and the served model).

Scaling: 600 points at good:bad odds of 50:1, and 20 points to double the odds (PDO).
    logit(PD) = intercept + sum_j coef_j x woe_j
    score     = base_points + sum_j points_j,  points_j = -factor x coef_j x woe_j,  factor = PDO / ln 2
The exported JSON carries woe, coef, intercept and points, and the API computes PD with exactly this formula,
in feature order, so the Node scorer matches Python to 1e-9 (golden-file test).
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression

from credx_ml.features import EMPLOYMENT_TYPES, FEATURES, Feature
from credx_ml.woe import Binning, bin_index, fit_categorical, fit_numeric, transform

PDO = 20.0
BASE_SCORE = 600.0
BASE_ODDS = 50.0
FACTOR = PDO / math.log(2.0)
OFFSET = BASE_SCORE - FACTOR * math.log(BASE_ODDS)


@dataclass(frozen=True)
class ScoreResult:
    pd: float
    logit: float
    score: float
    points: list[float]
    bins: list[int]


@dataclass(frozen=True)
class Scorecard:
    features: tuple[Feature, ...]
    binnings: tuple[Binning, ...]
    coefficients: tuple[float, ...]
    intercept: float


def fit(x: pd.DataFrame, y: pd.Series, seed: int, features: tuple[Feature, ...] = FEATURES) -> Scorecard:
    """Bins each feature on the training data, then fits an L2 logistic regression on the WoE values."""
    binnings = tuple(
        fit_categorical(f.name, x[f.name], y, EMPLOYMENT_TYPES)
        if f.kind == "categorical"
        else fit_numeric(f.name, x[f.name], y)
        for f in features
    )
    woe = woe_matrix(binnings, x)
    # WoE is high for good outcomes; fit P(bad), so coefficients are expected to be negative.
    model = LogisticRegression(C=1.0, max_iter=1000, random_state=seed)
    model.fit(woe, y.to_numpy(dtype=int))
    return Scorecard(features, binnings, tuple(float(c) for c in model.coef_[0]), float(model.intercept_[0]))


def woe_matrix(binnings: tuple[Binning, ...], x: pd.DataFrame) -> np.ndarray:
    return np.column_stack([transform(b, x[b.feature]) for b in binnings])


def logit_of(card: Scorecard, woes: list[float]) -> float:
    """intercept + sum of coef x woe, accumulated left to right in feature order (the Node scorer does the same)."""
    total = card.intercept
    for coef, woe in zip(card.coefficients, woes, strict=True):
        total += coef * woe
    return total


def pd_of(logit: float) -> float:
    return 1.0 / (1.0 + math.exp(-logit))


def bin_points(coef: float, woe: float) -> float:
    return -FACTOR * coef * woe


def base_points(card: Scorecard) -> float:
    return OFFSET - FACTOR * card.intercept


def score_row(card: Scorecard, row: dict[str, float | str]) -> ScoreResult:
    """PD, score, points per feature and the bins used, for one applicant."""
    idx = [bin_index(b, row[b.feature]) for b in card.binnings]
    woes = [b.bins[i].woe for b, i in zip(card.binnings, idx, strict=True)]
    points = [bin_points(c, w) for c, w in zip(card.coefficients, woes, strict=True)]
    logit = logit_of(card, woes)
    score = base_points(card)
    for p in points:
        score += p
    return ScoreResult(pd_of(logit), logit, score, points, idx)


def predict_pd(card: Scorecard, x: pd.DataFrame) -> np.ndarray:
    columns = [str(c) for c in x.columns]
    pds = []
    for values in x.to_numpy(dtype=object):
        row: dict[str, float | str] = dict(zip(columns, values, strict=True))
        pds.append(score_row(card, row).pd)
    return np.array(pds)


def reason_codes(card: Scorecard, points: list[float], top: int = 5) -> list[str]:
    """The top adverse features: where the applicant lost the most points against the best bin, worst first."""
    lost = []
    for b, coef, got in zip(card.binnings, card.coefficients, points, strict=True):
        best = max(bin_points(coef, bin_.woe) for bin_ in b.bins)
        lost.append((best - got, b.feature))
    lost.sort(key=lambda t: (-t[0], [f.name for f in card.features].index(t[1])))
    return [name for gap, name in lost[:top] if gap > 1e-9]
