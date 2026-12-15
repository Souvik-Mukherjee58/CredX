"""Versioned reason dictionary (09 ML architecture, "Explainability"): feature -> reason code and plain text.

A feature with no entry is reported with its raw name and flagged, never dropped.
"""

from __future__ import annotations

REASON_DICTIONARY_VERSION = "1"

REASONS: dict[str, tuple[str, str]] = {
    "dti": ("HIGH_DTI", "Existing and proposed EMIs take a high share of monthly income"),
    "utilization": ("HIGH_UTILIZATION", "Revolving credit lines are heavily used"),
    "delinquencies_24m": ("RECENT_DELINQUENCIES", "Payments were missed in the last 24 months"),
    "inquiries_6m": ("MANY_INQUIRIES", "Several recent applications for credit"),
    "history_months": ("SHORT_HISTORY", "Short credit history"),
    "log_income": ("LOW_INCOME", "Monthly income is low for the requested loan"),
    "employment_type": ("EMPLOYMENT_TYPE", "Employment type carries higher observed risk"),
}


def reason_for(feature: str) -> dict[str, object]:
    """The code and text of a feature's reason; unknown features keep their name and are flagged."""
    entry = REASONS.get(feature)
    if entry is None:
        return {"code": feature, "text": feature, "unknown": True}
    return {"code": entry[0], "text": entry[1], "unknown": False}
