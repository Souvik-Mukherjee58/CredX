"""Fails when the mutmut kill rate is below the floor (quality run 3.1, CI job `ml`).

The floor is set from a measured run (docs/evidence/phase-3/ml/mutmut-cicd-stats.json) and is only ever raised.
Kill rate = killed / total, so mutants with no covering test count against it.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

FLOOR = 0.89  # measured 740 / 830 = 0.8916 on 2026-12-15


def kill_rate(stats: dict[str, int]) -> float:
    total = stats["total"]
    return stats["killed"] / total if total else 0.0


def main(path: str = "mutants/mutmut-cicd-stats.json") -> int:
    stats = json.loads(Path(path).read_text(encoding="utf-8"))
    rate = kill_rate(stats)
    print(f"mutmut kill rate {rate:.4f} ({stats['killed']}/{stats['total']}), floor {FLOOR:.2f}")
    return 0 if rate >= FLOOR else 1


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
