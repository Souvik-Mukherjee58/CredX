"""Exact-value tests: pin the arithmetic of WoE, PSI, calibration, risk bands and the fairness JSON so that a
changed operator or constant fails a test (mutation testing, mutmut floor in CI)."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from credx_ml import fairness, metrics
from credx_ml.woe import SMOOTHING, fit_categorical, fit_numeric, information_value


def test_fit_numeric_counts_rates_and_woe_per_bin_exactly() -> None:
    values = pd.Series([1.0, 1.0, 2.0, 2.0, 3.0, 3.0, 4.0, 4.0])
    y = pd.Series([1, 1, 1, 0, 0, 0, 0, 0])
    b = fit_numeric("x", values, y, max_bins=2)
    assert [(bin_.lower, bin_.upper) for bin_ in b.bins] == [(None, 2.5), (2.5, None)]
    assert [bin_.count for bin_ in b.bins] == [4, 4]
    assert [bin_.bad_rate for bin_ in b.bins] == [0.75, 0.0]
    goods, bads = 5, 3
    expected = [
        math.log(((1 + SMOOTHING) / (goods + SMOOTHING)) / ((3 + SMOOTHING) / (bads + SMOOTHING))),
        math.log(((4 + SMOOTHING) / (goods + SMOOTHING)) / ((0 + SMOOTHING) / (bads + SMOOTHING))),
    ]
    assert [bin_.woe for bin_ in b.bins] == pytest.approx(expected, abs=1e-12)
    iv = information_value(b, goods, bads)
    manual = sum(
        ((g + SMOOTHING) / (goods + SMOOTHING) - (bd + SMOOTHING) / (bads + SMOOTHING)) * w
        for g, bd, w in ((1, 3, expected[0]), (4, 0, expected[1]))
    )
    assert iv == pytest.approx(manual, abs=1e-12)


def test_fit_numeric_bounds_are_inclusive_below_exclusive_above() -> None:
    b = fit_numeric("x", pd.Series([0.0, 10.0, 10.0, 20.0]), pd.Series([1, 0, 0, 0]), max_bins=2)
    edge = b.bins[0].upper
    assert edge == 10.0
    assert [bin_.count for bin_ in b.bins] == [1, 3]


def test_fit_categorical_woe_exactly() -> None:
    b = fit_categorical("c", pd.Series(["A", "A", "B", "B"]), pd.Series([1, 0, 0, 0]), ("A", "B"))
    goods, bads = 3, 1
    assert b.bins[0].woe == pytest.approx(math.log((1.5 / 3.5) / (1.5 / 1.5)))
    assert b.bins[1].woe == pytest.approx(math.log((2.5 / 3.5) / (0.5 / 1.5)))
    assert [bin_.bad_rate for bin_ in b.bins] == [0.5, 0.0]
    assert goods + bads == sum(bin_.count for bin_ in b.bins)


def test_psi_matches_the_formula_on_known_shares() -> None:
    expected = np.array([0.0] * 50 + [1.0] * 50)
    actual = np.array([0.0] * 20 + [1.0] * 80)
    value = metrics.psi(expected, actual, bins=2)
    manual = (0.2 - 0.5) * math.log(0.2 / 0.5) + (0.8 - 0.5) * math.log(0.8 / 0.5)
    assert value == pytest.approx(manual, abs=1e-12)
    assert metrics.psi(np.zeros(10), np.zeros(10), bins=4) == pytest.approx(0.0)


def test_calibration_bins_exactly() -> None:
    y = np.array([0, 1, 0, 1])
    p = np.array([0.1, 0.2, 0.7, 0.8])
    assert metrics.calibration(y, p, bins=2) == [
        {"meanPredicted": pytest.approx(0.15), "observedRate": 0.5, "count": 2.0},
        {"meanPredicted": pytest.approx(0.75), "observedRate": 0.5, "count": 2.0},
    ]
    assert metrics.expected_calibration_error(y, p, bins=2) == pytest.approx((2 * 0.35 + 2 * 0.25) / 4)


def test_calibration_slope_and_intercept_recover_a_known_miscalibration() -> None:
    rng = np.random.default_rng(9)
    z = rng.normal(-1.0, 1.0, 40000)
    p_true = 1 / (1 + np.exp(-z))
    y = (rng.random(40000) < p_true).astype(int)
    shown = 1 / (1 + np.exp(-(z / 2)))  # predicted logit is half the true logit: slope 2, intercept 0
    cal = metrics.calibration_slope_intercept(y, shown)
    assert cal["slope"] == pytest.approx(2.0, abs=0.1)
    assert cal["intercept"] == pytest.approx(0.0, abs=0.08)


def test_risk_bands_exact_edges_counts_and_rates() -> None:
    p = np.array([0.0, 0.049, 0.05, 0.099, 0.10, 0.2, 0.349, 0.35, 0.99])
    y = np.array([0, 0, 1, 0, 1, 1, 0, 1, 1])
    bands = metrics.risk_bands(y, p)
    assert [b["count"] for b in bands] == [2, 2, 1, 2, 2]
    assert [b["defaultRate"] for b in bands] == [0.0, 0.5, 1.0, 0.5, 1.0]
    assert bands[0]["pdRange"] == [0.0, 0.05] and bands[4]["pdRange"] == [0.35, 1.0]
    assert bands[2]["meanPd"] == pytest.approx(0.10)
    empty = metrics.risk_bands(np.array([0]), np.array([0.01]))
    assert empty[1] == {"band": "B", "pdRange": [0.05, 0.1], "count": 0, "meanPd": None, "defaultRate": None}


def test_ks_and_best_threshold_exactly() -> None:
    y = np.array([0, 1, 0, 1])
    p = np.array([0.1, 0.4, 0.3, 0.2])
    assert metrics.ks(y, p) == pytest.approx(0.5)
    costs = {"approveBad": 1.0, "declineGood": 0.5}
    best = metrics.best_threshold(y, p, costs)
    # 0.11 approves only the good borrower at PD 0.1: one good declined (0.5), no bad approved.
    assert best["threshold"] == 0.11
    assert best["expectedCost"] == pytest.approx(0.5 / 4)
    assert best["approvalRate"] == 0.25


def test_bootstrap_ci_is_seeded_and_ordered() -> None:
    rng = np.random.default_rng(2)
    p = rng.uniform(0, 1, 500)
    y = (rng.random(500) < p).astype(int)
    a = metrics.bootstrap_ci(y, p, seed=4, resamples=30)
    assert a == metrics.bootstrap_ci(y, p, seed=4, resamples=30)
    assert set(a) == {"auc", "ks", "brier"}
    for v in a.values():
        assert v["low"] < v["high"]
    assert a["auc"]["low"] > 0.6


def test_attribute_report_json_and_reference_rules_exactly() -> None:
    y = np.array([0, 0, 0, 1, 0, 1])
    approve = np.array([True, True, False, True, False, False])
    groups = np.array(["A", "A", "A", "B", "B", "B"])
    r = fairness.attribute_report("g", y, approve, groups)
    assert r.reference == "B"
    assert r.to_json() == {
        "groups": {
            "A": {"count": 3, "approvalRate": pytest.approx(2 / 3), "truePositiveRateGood": pytest.approx(2 / 3)},
            "B": {"count": 3, "approvalRate": pytest.approx(1 / 3), "truePositiveRateGood": 0.0},
        },
        "reference": "B",
        "adverseImpactRatio": pytest.approx(0.5),
        "equalOpportunityDifference": pytest.approx(2 / 3),
        "withinLimits": False,
    }
    bigger = fairness.attribute_report("g", np.append(y, 0), np.append(approve, True), np.append(groups, "A"))
    assert bigger.reference == "A"


def test_within_limits_boundaries() -> None:
    base = fairness.AttributeReport("g", {}, "A", 0.80, 0.10)
    assert base.within_limits is True
    assert fairness.AttributeReport("g", {}, "A", 0.7999, 0.0).within_limits is False
    assert fairness.AttributeReport("g", {}, "A", 1.0, -0.1001).within_limits is False
    assert fairness.AttributeReport("g", {}, "A", 1.0, -0.10).within_limits is True


def test_report_lists_limits_and_fails_when_any_attribute_fails() -> None:
    n = 400
    y = np.zeros(n, dtype=int)
    pd_values = np.where(np.arange(n) < 200, 0.1, 0.9)
    protected = pd.DataFrame(
        {"a": np.where(np.arange(n) < 200, "X", "Y"), "b": np.where(np.arange(n) % 2 == 0, "P", "Q")}
    )
    feats = pd.DataFrame({"f": np.arange(n, dtype=float)})
    r = fairness.report(y, pd_values, protected, 0.5, feats, seed=1)
    assert r["limits"] == {"adverseImpactRatioMin": 0.8, "equalOpportunityDifferenceMax": 0.1}
    attrs = r["attributes"]
    assert isinstance(attrs, dict)
    assert attrs["a"]["withinLimits"] is False and attrs["b"]["withinLimits"] is True
    assert r["withinLimits"] is False
    assert attrs["a"]["proxies"][0]["feature"] == "f"
