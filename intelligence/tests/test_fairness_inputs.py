"""Fairness gate inputs (SDE-3 hardening, task 7; R3-F-03): group values compare as one type, and an attribute the gate
cannot judge (missing values, rows that do not match the outcomes, a constant or single-group attribute) is refused,
never passed vacuously. SYNTHETIC values only."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from credx_ml import fairness

Y = np.array([0, 0, 1, 1, 0, 0, 1, 1])
FAVOUR_FIRST = np.array([True, True, True, False, False, False, False, False])


@pytest.mark.parametrize(
    "groups",
    [
        np.array([1, 1, 1, 1, 2, 2, 2, 2]),
        np.array([1.0, 1.0, 1.0, 1.0, 2.0, 2.0, 2.0, 2.0]),
        np.array(["a", "a", "a", "a", "b", "b", "b", "b"]),
        np.array([True, True, True, True, False, False, False, False]),
        np.array([1, "1", 1.0, " 1 ", 2, "2", 2.0, 2], dtype=object),
    ],
    ids=["int", "float", "str", "bool", "mixed forms of one value"],
)
def test_numeric_string_and_boolean_groups_measure_the_same_gap(groups: np.ndarray) -> None:
    r = fairness.attribute_report("g", Y, FAVOUR_FIRST, groups)
    assert sorted(r.groups.values(), key=lambda g: -g.approval_rate)[0].approval_rate == 0.75
    assert len(r.groups) == 2 and all(g.count == 4 for g in r.groups.values())
    assert r.adverse_impact_ratio == 0.0
    assert r.within_limits is False


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (True, "true"),
        (np.bool_(False), "false"),
        (3, "3"),
        (np.int64(-4), "-4"),
        (2.0, "2"),
        (np.float32(2.5), "2.5"),
        (0.1, "0.1"),
        (" 7 ", "7"),
        ("7.0", "7"),
        ("-1.5", "-1.5"),
        ("Group A", "Group A"),
        (" x ", "x"),
        ("inf", "inf"),
        ("+inf", "+inf"),
        ("-Infinity", "-Infinity"),
        ("1e3", "1000"),
        (".5", "0.5"),
        ("1.", "1"),
        ("1.2.3", "1.2.3"),
        (None, None),
        (pd.NA, None),
        (float("nan"), None),
        (np.float64("nan"), None),
        ("", None),
        ("   ", None),
        ("NaN", None),
        ("null", None),
        ("N/A", None),
        ("none", None),
        ("na", None),
    ],
)
def test_label_is_one_canonical_text_per_value(value: object, expected: str | None) -> None:
    assert fairness.label(value) == expected


def test_labels_keeps_order_and_reports_the_attribute_name() -> None:
    assert list(fairness.labels("g", np.array([2, "1", 2.0]), 3)) == ["2", "1", "2"]
    with pytest.raises(fairness.FairnessInputError, match=r"^age: 2 attribute rows do not match 3 outcome rows$"):
        fairness.labels("age", np.array([1, 2]), 3)
    with pytest.raises(fairness.FairnessInputError, match=r"^age: missing values$"):
        fairness.labels("age", np.array([1, None, 2], dtype=object), 3)
    with pytest.raises(fairness.FairnessInputError, match=r"^age: needs at least two groups to compare$"):
        fairness.labels("age", np.array([1, 1.0, "1"], dtype=object), 3)


def test_attribute_report_names_the_attribute_it_refuses() -> None:
    with pytest.raises(fairness.FairnessInputError, match=r"^region: needs at least two groups to compare$"):
        fairness.attribute_report("region", Y, FAVOUR_FIRST, np.array(["x"] * 8))


def test_no_approvals_in_any_group_is_an_impact_ratio_of_one() -> None:
    r = fairness.attribute_report("g", Y, np.zeros(8, dtype=bool), np.array(["a"] * 4 + ["b"] * 4))
    assert r.adverse_impact_ratio == 1.0


def test_total_discrimination_fails_the_gate() -> None:
    groups = np.array([0, 0, 0, 0, 1, 1, 1, 1])
    approve = np.array([True] * 4 + [False] * 4)
    r = fairness.attribute_report("g", Y, approve, groups)
    assert r.adverse_impact_ratio == 0.0 and abs(r.equal_opportunity_difference) == 1.0
    assert r.within_limits is False


@pytest.mark.parametrize(
    ("groups", "message"),
    [
        (np.array(["a", "a", None, "a", "b", "b", "b", "b"], dtype=object), "missing"),
        (np.array([1.0, 1.0, np.nan, 1.0, 2.0, 2.0, 2.0, 2.0]), "missing"),
        (np.array(["a", "a", "", "a", "b", "b", "b", "b"], dtype=object), "missing"),
        (np.array(["a", "a", "a", "a", "b", "b", "b"], dtype=object), "rows"),
        (np.array(["a"] * 8, dtype=object), "at least two groups"),
        (np.array([7] * 8), "at least two groups"),
    ],
    ids=["None", "NaN", "empty string", "unmatched rows", "constant string", "constant number"],
)
def test_attributes_the_gate_cannot_judge_are_refused(groups: np.ndarray, message: str) -> None:
    with pytest.raises(fairness.FairnessInputError, match=message):
        fairness.attribute_report("g", Y, FAVOUR_FIRST, groups)


def test_report_refuses_protected_rows_that_do_not_match_the_outcomes() -> None:
    protected = pd.DataFrame({"g": ["a", "b"] * 3})
    features = pd.DataFrame({"f": np.arange(8.0)})
    with pytest.raises(fairness.FairnessInputError, match="rows"):
        fairness.report(Y, np.full(8, 0.1), protected, 0.5, features, seed=1)


def test_training_stops_with_exit_2_when_the_gate_cannot_judge_an_attribute(
    monkeypatch: pytest.MonkeyPatch, tmp_path: object
) -> None:
    from credx_ml import train

    def refuse(*_args: object, **_kwargs: object) -> object:
        raise fairness.FairnessInputError("g: needs at least two groups to compare")

    monkeypatch.setattr(train, "run", refuse)
    out = str(tmp_path)
    code = train.main(["--n", "500", "--out", out, "--model-dir", out, "--golden", f"{out}/golden.json"])
    assert code == 2
