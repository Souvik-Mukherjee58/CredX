"""The mutation floor check counts untested mutants against the rate and fails below the floor."""

from __future__ import annotations

import json
from pathlib import Path

from tools.mutation_floor import FLOOR, kill_rate, main


def test_kill_rate_counts_every_mutant() -> None:
    assert kill_rate({"killed": 740, "total": 830}) == 740 / 830
    assert kill_rate({"killed": 0, "total": 0}) == 0.0


def test_main_passes_at_the_floor_and_fails_below(tmp_path: Path) -> None:
    at = tmp_path / "at.json"
    at.write_text(json.dumps({"killed": int(FLOOR * 100), "total": 100}), encoding="utf-8")
    below = tmp_path / "below.json"
    below.write_text(json.dumps({"killed": int(FLOOR * 100) - 1, "total": 100}), encoding="utf-8")
    assert main(str(at)) == 0
    assert main(str(below)) == 1
