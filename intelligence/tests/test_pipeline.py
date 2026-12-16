"""Dataset loading, scorecard maths, export and an end-to-end training run on small SYNTHETIC data."""

from __future__ import annotations

import json
import math
from pathlib import Path

import pandas as pd
import pytest

from credx_ml import scorecard, train
from credx_ml.dataset import REQUIRED, DatasetError, load, load_csv, validate
from credx_ml.export import data_sha256, write_json
from credx_ml.features import FEATURE_NAMES, build
from credx_ml.synthetic import SYNTHETIC_LABEL, generate


def test_generator_is_deterministic_labelled_and_plausible() -> None:
    a, b = generate(2000, 7), generate(2000, 7)
    pd.testing.assert_frame_equal(a, b)
    assert set(a["record_label"]) == {SYNTHETIC_LABEL}
    assert 0.02 < a["defaulted"].mean() < 0.5
    assert a["application_month"].between(0, 23).all()
    assert (a["monthly_income"] >= 10_000).all()
    assert not generate(2000, 8).equals(a)


def test_csv_with_a_column_map_needs_no_code_change(tmp_path: Path) -> None:
    src = generate(300, 1).rename(columns={"monthly_income": "income_inr", "defaulted": "bad_flag"})
    csv = tmp_path / "external.csv"
    src.to_csv(csv, index=False)
    mapping = {name: name for name in REQUIRED} | {
        "monthly_income": "income_inr",
        "defaulted": "bad_flag",
        "applicant_id": "applicant_id",
    }
    cmap = tmp_path / "map.json"
    cmap.write_text(json.dumps(mapping), encoding="utf-8")
    df, protected = load(csv, cmap, None, (0, 0))
    assert len(df) == 300 and "dti" in df.columns and protected is None
    attrs = tmp_path / "protected.csv"
    pd.DataFrame({"applicant_id": src["applicant_id"], "region": "NORTH"}).to_csv(attrs, index=False)
    _df, prot = load(csv, cmap, attrs, (0, 0))
    assert prot is not None and list(prot.columns) == ["region"] and len(prot) == 300
    with pytest.raises(DatasetError, match="column-map"):
        load(csv, None, None, (0, 0))
    with pytest.raises(DatasetError, match="not in the CSV"):
        load_csv(csv, {"monthly_income": "nope"})
    cmap.write_text("[1, 2]", encoding="utf-8")
    with pytest.raises(DatasetError, match="JSON object"):
        load(csv, cmap, None, (0, 0))


def test_validate_rejects_missing_fields_wrong_types_and_bad_labels() -> None:
    good = generate(50, 2)
    with pytest.raises(DatasetError, match="missing canonical fields: emi"):
        validate(good.drop(columns=["emi"]))
    with pytest.raises(DatasetError, match="monthly_income must be number"):
        validate(good.assign(monthly_income="x"))
    with pytest.raises(DatasetError, match="0 or 1"):
        validate(good.assign(defaulted=2))


def test_scorecard_pd_score_points_and_reasons_are_consistent() -> None:
    df = validate(generate(4000, 3))
    x, y = build(df), df["defaulted"]
    card = scorecard.fit(x, y, seed=3)
    assert all(c < 0 for c in card.coefficients[:2])  # higher WoE (safer bins) lowers the risk
    row = {str(k): v for k, v in x.iloc[0].to_dict().items()}
    r = scorecard.score_row(card, row)
    assert r.pd == pytest.approx(1 / (1 + math.exp(-r.logit)))
    assert r.score == pytest.approx(scorecard.base_points(card) + sum(r.points))
    assert r.score == pytest.approx(scorecard.OFFSET - scorecard.FACTOR * r.logit)
    reasons = scorecard.reason_codes(card, r.points)
    assert len(reasons) <= 5 and set(reasons) <= set(FEATURE_NAMES)
    best = [
        max(scorecard.bin_points(c, b.woe) for b in bins.bins)
        for bins, c in zip(card.binnings, card.coefficients, strict=True)
    ]
    assert scorecard.reason_codes(card, best) == []


def test_write_json_is_stable_and_hashed(tmp_path: Path) -> None:
    sha1 = write_json(tmp_path / "a.json", {"b": 1.1, "a": [1, 2]})
    sha2 = write_json(tmp_path / "b.json", {"a": [1, 2], "b": 1.1})
    assert sha1 == sha2 and len(sha1) == 64
    assert data_sha256(generate(10, 1)) == data_sha256(generate(10, 1))


def test_training_run_end_to_end(tmp_path: Path) -> None:
    code = train.main(
        [
            "--out",
            str(tmp_path / "out"),
            "--model-dir",
            str(tmp_path / "models"),
            "--golden",
            str(tmp_path / "g.json"),
            "--n",
            "6000",
            "--seed",
            "11",
        ]
    )
    report = json.loads((tmp_path / "out" / "metrics.json").read_text(encoding="utf-8"))
    model = json.loads((tmp_path / "models" / "credx-pd-scorecard" / "1.0.0.json").read_text(encoding="utf-8"))
    golden = json.loads((tmp_path / "g.json").read_text(encoding="utf-8"))
    assert code in (0, 2)
    assert report["label"] == "SYNTHETIC" and model["label"] == "SYNTHETIC"
    assert 0.5 < report["scorecard"]["outOfTime"]["auc"] <= 1.0
    assert report["splits"] == {"trainMonthsBefore": 15, "validationMonths": [15, 17], "outOfTimeFrom": 18}
    assert [f["name"] for f in model["features"]] == list(FEATURE_NAMES)
    assert len(golden["cases"]) == 200 and golden["modelSha256"] == report["model"]["sha256"]
    assert (code == 0) == report["fairness"]["withinLimits"]
    assert set(report["fairness"]["attributes"]) == {"age_band", "gender", "region"}
    assert report["scorecard"]["outOfTime"]["gini"] == pytest.approx(2 * report["scorecard"]["outOfTime"]["auc"] - 1)
    assert all(c["reasons"] == [r for r in c["reasons"] if r.isupper()] for c in golden["cases"])
    assert model["featureVersion"] == "1" and model["reasonDictionaryVersion"] == "1"


def test_training_on_a_csv_without_protected_attributes_is_refused(tmp_path: Path) -> None:
    """G3-F-02: the fairness gate cannot be skipped by leaving out --protected."""
    src = generate(300, 3)
    csv = tmp_path / "external.csv"
    src.to_csv(csv, index=False)
    cmap = tmp_path / "map.json"
    cmap.write_text(json.dumps({name: name for name in REQUIRED}), encoding="utf-8")
    code = train.main(
        [
            "--out",
            str(tmp_path),
            "--model-dir",
            str(tmp_path / "m"),
            "--golden",
            str(tmp_path / "g.json"),
            "--csv",
            str(csv),
            "--column-map",
            str(cmap),
        ]
    )
    assert code == 2
    assert not (tmp_path / "m").exists()


def test_a_protected_file_without_attribute_columns_is_refused(tmp_path: Path) -> None:
    """R2-F-08: an attributes file that holds only applicant_id cannot pass the fairness gate."""
    src = generate(300, 4)
    csv = tmp_path / "external.csv"
    src.to_csv(csv, index=False)
    cmap = tmp_path / "map.json"
    cmap.write_text(json.dumps({name: name for name in REQUIRED} | {"applicant_id": "applicant_id"}), encoding="utf-8")
    attrs = tmp_path / "protected.csv"
    pd.DataFrame({"applicant_id": src["applicant_id"]}).to_csv(attrs, index=False)
    args = ["--out", str(tmp_path), "--model-dir", str(tmp_path / "m"), "--golden", str(tmp_path / "g.json")]
    code = train.main([*args, "--csv", str(csv), "--column-map", str(cmap), "--protected", str(attrs)])
    assert code == 2
    assert not (tmp_path / "m").exists()


def test_feature_golden_generator_reproduces_the_committed_fixture(tmp_path: Path) -> None:
    """R2-F-09: the parity fixture comes from committed code. The same case set, identical strings, and numbers within
    1e-12 relative: libm differs between platforms in the last bit (CI on Linux, fixture written on Windows)."""
    from credx_ml import feature_golden

    out = tmp_path / "feature-golden.json"
    assert feature_golden.main([str(out)]) == 0
    committed = Path(__file__).resolve().parents[2] / "apps" / "api" / "tests" / "fixtures" / "feature-golden.json"
    made, kept = json.loads(out.read_text(encoding="utf-8")), json.loads(committed.read_text(encoding="utf-8"))
    assert made["featureVersion"] == kept["featureVersion"]
    assert len(made["cases"]) == len(kept["cases"]) == 205
    for a, b in zip(made["cases"], kept["cases"], strict=True):
        for part in ("raw", "features"):
            assert a[part].keys() == b[part].keys()
            for key, value in a[part].items():
                if isinstance(value, str):
                    assert value == b[part][key]
                else:
                    assert value == pytest.approx(b[part][key], rel=1e-12, abs=1e-12)
