"""Feature engineering and WoE binning (the mutation-tested core)."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from credx_ml.features import FEATURE_NAMES, build, clip_ratio, log_income, normalize_employment
from credx_ml.woe import (
    SMOOTHING,
    bin_index,
    fit_categorical,
    fit_numeric,
    information_value,
    quantile_edges,
    transform,
    woe_value,
)


def _frame() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "dti": [-0.5, 0.3, 9.0],
            "utilization": [0.2, 2.0, -1.0],
            "delinquencies_24m": [0, -2, 3],
            "inquiries_6m": [1, -1, 4],
            "history_months": [10.0, -5.0, 300.0],
            "monthly_income": [0.0, 60000.0, -10.0],
            "employment_type": ["salaried", " SELF_EMPLOYED ", "student"],
        }
    )


def test_build_clips_and_normalizes_in_feature_order() -> None:
    out = build(_frame())
    assert tuple(out.columns) == FEATURE_NAMES
    assert out["dti"].tolist() == [0.0, 0.3, 5.0]
    assert out["utilization"].tolist() == [0.2, 1.5, 0.0]
    assert out["delinquencies_24m"].tolist() == [0, 0, 3]
    assert out["inquiries_6m"].tolist() == [1, 0, 4]
    assert out["history_months"].tolist() == [10.0, 0.0, 300.0]
    assert out["employment_type"].tolist() == ["SALARIED", "SELF_EMPLOYED", "OTHER"]
    assert out["log_income"].tolist() == [0.0, pytest.approx(math.log(60000.0)), 0.0]


def test_helpers_keep_missing_values_and_bounds() -> None:
    s = pd.Series([np.nan, -1.0, 0.5, 7.0])
    clipped = clip_ratio(s, 2.0)
    assert math.isnan(clipped.iloc[0])
    assert clipped.iloc[1:].tolist() == [0.0, 0.5, 2.0]
    assert normalize_employment(pd.Series(["other", "OTHER", "x"])).tolist() == ["OTHER", "OTHER", "OTHER"]
    assert log_income(pd.Series([1.0, math.e])).tolist() == [0.0, pytest.approx(1.0)]


def test_woe_value_is_positive_for_mostly_good_bins_and_smoothed() -> None:
    assert woe_value(90, 10, 100, 100) > 0
    assert woe_value(10, 90, 100, 100) < 0
    assert woe_value(50, 50, 100, 100) == pytest.approx(0.0)
    assert woe_value(0, 0, 10, 10) == pytest.approx(math.log(SMOOTHING / 10.5 / (SMOOTHING / 10.5)))
    assert math.isfinite(woe_value(0, 5, 10, 10))


def test_quantile_edges_are_unique_increasing_and_above_the_minimum() -> None:
    edges = quantile_edges(pd.Series([0, 0, 0, 0, 1, 2, 3, 4, 5, 6], dtype=float), 5)
    assert edges == sorted(set(edges))
    assert all(e > 0 for e in edges)
    assert quantile_edges(pd.Series([3.0] * 10), 5) == []


def test_numeric_binning_covers_every_value_and_orders_bins() -> None:
    values = pd.Series(np.arange(100, dtype=float))
    y = pd.Series([1 if v < 30 else 0 for v in range(100)])
    b = fit_numeric("x", values, y, max_bins=5)
    assert b.bins[0].lower is None and b.bins[-1].upper is None
    assert sum(bin_.count for bin_ in b.bins) == 100
    assert b.bins[0].bad_rate == 1.0 and b.bins[-1].bad_rate == 0.0
    assert b.bins[0].woe < b.bins[-1].woe
    assert quantile_edges(values, 5)[0] == pytest.approx(19.8)  # numpy linear quantile of 0..99 at 20%
    assert [bin_index(b, v) for v in (-5.0, 0.0, 19.7, 19.8, 1e9)] == [0, 0, 0, 1, 4]
    assert transform(b, pd.Series([0.0, 99.0])).tolist() == [b.bins[0].woe, b.bins[-1].woe]


def test_categorical_binning_sends_unknown_categories_to_the_last_bin() -> None:
    values = pd.Series(["A", "A", "B", "C"])
    y = pd.Series([1, 0, 0, 1])
    b = fit_categorical("cat", values, y, ("A", "B", "C"))
    assert [bin_.category for bin_ in b.bins] == ["A", "B", "C"]
    assert [bin_.count for bin_ in b.bins] == [2, 1, 1]
    assert bin_index(b, "B") == 1
    assert bin_index(b, "Z") == 2


def test_information_value_is_zero_without_signal_and_positive_with_it() -> None:
    values = pd.Series(np.arange(200, dtype=float))
    flat = fit_numeric("x", values, pd.Series([i % 2 for i in range(200)]))
    strong = fit_numeric("x", values, pd.Series([1 if i < 100 else 0 for i in range(200)]))
    assert information_value(flat, 100, 100) == pytest.approx(0.0, abs=0.05)
    assert information_value(strong, 100, 100) > 1.0
