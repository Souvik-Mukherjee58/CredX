"""Validation metrics, cost threshold and fairness gaps."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from credx_ml import fairness, metrics


def test_auc_ks_brier_on_a_perfect_and_a_useless_model() -> None:
    y = np.array([0, 0, 1, 1])
    perfect = np.array([0.1, 0.2, 0.8, 0.9])
    assert metrics.auc(y, perfect) == 1.0
    assert metrics.ks(y, perfect) == 1.0
    assert metrics.brier(y, perfect) == pytest.approx((0.01 + 0.04 + 0.04 + 0.01) / 4)
    flat = np.full(4, 0.5)
    assert metrics.auc(y, flat) == 0.5
    assert metrics.ks(y, np.array([0.1, 0.9, 0.1, 0.9])) == pytest.approx(0.5)


def test_calibration_bins_have_equal_counts_and_observed_rates() -> None:
    y = np.array([0] * 10 + [1] * 10)
    p = np.linspace(0.0, 1.0, 20)
    bins = metrics.calibration(y, p, bins=2)
    assert [b["count"] for b in bins] == [10.0, 10.0]
    assert [b["observedRate"] for b in bins] == [0.0, 1.0]
    assert bins[0]["meanPredicted"] < bins[1]["meanPredicted"]


def test_psi_is_zero_for_the_same_distribution_and_grows_with_shift() -> None:
    rng = np.random.default_rng(1)
    base = rng.normal(0, 1, 5000)
    assert metrics.psi(base, base) == pytest.approx(0.0, abs=1e-12)
    small = metrics.psi(base, rng.normal(0.1, 1, 5000))
    large = metrics.psi(base, rng.normal(1.0, 1, 5000))
    assert 0 < small < 0.1 < 0.25 < large


def test_expected_cost_and_best_threshold() -> None:
    y = np.array([0, 0, 0, 1])
    p = np.array([0.05, 0.10, 0.30, 0.40])
    costs = {"approveBad": 0.6, "declineGood": 0.08}
    assert metrics.expected_cost(y, p, 0.35, costs) == pytest.approx(0.0)
    assert metrics.expected_cost(y, p, 0.5, costs) == pytest.approx(0.6 / 4)
    assert metrics.expected_cost(y, p, 0.01, costs) == pytest.approx(3 * 0.08 / 4)
    best = metrics.best_threshold(y, p, costs)
    assert best == {"threshold": 0.31, "expectedCost": 0.0, "approvalRate": 0.75}


def test_attribute_report_measures_adverse_impact_and_equal_opportunity() -> None:
    y = np.array([0, 0, 1, 1, 0, 0, 1, 1])
    approve = np.array([True, True, True, False, False, False, False, False])
    groups = np.array(["A", "A", "A", "A", "B", "B", "B", "B"])
    r = fairness.attribute_report("g", y, approve, groups)
    assert r.groups["A"].approval_rate == 0.75 and r.groups["B"].approval_rate == 0.0
    assert r.groups["A"].tpr_good == 1.0 and r.groups["B"].tpr_good == 0.0
    assert r.reference == "B"  # equal sizes: the later name wins the tie, deterministically
    assert r.adverse_impact_ratio == 0.0
    assert r.equal_opportunity_difference == 1.0
    assert r.within_limits is False
    even = fairness.attribute_report("g", y, np.ones(8, dtype=bool), groups)
    assert even.adverse_impact_ratio == 1.0 and even.equal_opportunity_difference == 0.0 and even.within_limits


def test_report_covers_every_attribute_and_finds_a_planted_proxy() -> None:
    rng = np.random.default_rng(3)
    n = 2000
    attr = rng.choice(["X", "Y"], size=n)
    features = pd.DataFrame({"proxy": (attr == "X") + rng.normal(0, 0.1, n), "noise": rng.normal(0, 1, n)})
    y = rng.integers(0, 2, n)
    protected = pd.DataFrame({"attr": attr, "other": rng.choice(["P", "Q"], size=n)})
    r = fairness.report(y, np.full(n, 0.1), protected, 0.5, features, seed=3)
    attributes = r["attributes"]
    assert isinstance(attributes, dict) and set(attributes) == {"attr", "other"}
    proxies = attributes["attr"]["proxies"]
    assert [p["feature"] for p in proxies] == ["proxy", "noise"]
    assert proxies[0]["mutualInformation"] > proxies[1]["mutualInformation"]
    assert r["withinLimits"] is True


def test_extra_metrics_gini_pr_auc_calibration_ece_bands_and_bootstrap() -> None:
    rng = np.random.default_rng(5)
    p = rng.uniform(0.01, 0.6, 3000)
    y = (rng.random(3000) < p).astype(int)
    assert metrics.pr_auc(y, p) > y.mean()
    cal = metrics.calibration_slope_intercept(y, p)
    assert abs(cal["slope"] - 1.0) < 0.2 and abs(cal["intercept"]) < 0.3
    assert metrics.expected_calibration_error(y, p) < 0.05
    assert metrics.expected_calibration_error(y, np.clip(p * 1.5, 0, 1)) > metrics.expected_calibration_error(y, p)
    bands = metrics.risk_bands(y, p)
    assert [b["band"] for b in bands] == ["A", "B", "C", "D", "E"]
    assert sum(int(str(b["count"])) for b in bands) == 3000
    ci = metrics.bootstrap_ci(y, p, seed=1, resamples=50)
    assert ci["auc"]["low"] < metrics.auc(y, p) < ci["auc"]["high"]
