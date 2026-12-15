"""SYNTHETIC borrower generator. Every record is invented; no real person, bureau or lender data is used.

Generating process (documented in docs/model-cards/0001-credx-pd-scorecard.md, "Data"):

- Application month: uniform over 24 months, index 0 to 23 (no calendar dates of real people).
- Monthly income (INR): lognormal around 60,000 (sigma 0.5), clipped to 10,000..1,000,000.
  Synthetic group B (30% of records, never a model feature) has incomes 10% lower: a realistic proxy effect.
- Employment: SALARIED 60%, SELF_EMPLOYED 30%, OTHER 10%.
- Existing obligations: income x Beta(2, 6).
- Loan: amount = income x Uniform(3, 24); tenure in {12, 24, 36, 48, 60}; annual rate Uniform(0.10, 0.24).
- Bureau-like fields: credit history months Uniform(0, 240); delinquencies in 24 months Poisson(0.3);
  revolving utilization Beta(2, 5); credit inquiries in 6 months Poisson(1.0).
- DTI = (obligations + EMI) / income, with the annuity EMI.
- Protected attributes (generate_protected): age band, gender and region, written to a separate frame and never
  joined into the features. Age band follows credit history length (a realistic proxy); region WEST is more
  common in the lower-income latent group; gender is independent of everything. None has a direct effect on default.
- Default (12-month bad flag) is Bernoulli(sigmoid(z)) with
  z = -3.2 + 2.5 (DTI - 0.4) + 0.9 delinquencies + 1.5 (utilization - 0.3) + 0.15 inquiries
      - 0.004 history_months + 0.3 [SELF_EMPLOYED] + 0.25 [month >= 18]
  The last term is a synthetic economic shock in the final 6 months, so out-of-time tests see drift.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

SYNTHETIC_LABEL = "SYNTHETIC"
MONTHS = 24
SHOCK_FROM_MONTH = 18

COEFFICIENTS: dict[str, float] = {
    "intercept": -3.2,
    "dti": 2.5,
    "delinquencies_24m": 0.9,
    "utilization": 1.5,
    "inquiries_6m": 0.15,
    "history_months": -0.004,
    "self_employed": 0.3,
    "shock": 0.25,
}


def annuity_emi(principal: np.ndarray, annual_rate: np.ndarray, tenure: np.ndarray) -> np.ndarray:
    """Monthly instalment of an annuity loan (float, training only; the API uses exact money maths)."""
    r = annual_rate / 12.0
    growth = (1.0 + r) ** tenure
    emi: np.ndarray = principal * r * growth / (growth - 1.0)
    return emi


def _default_logit(df: pd.DataFrame) -> np.ndarray:
    c = COEFFICIENTS
    z = (
        c["intercept"]
        + c["dti"] * (df["dti"].to_numpy() - 0.4)
        + c["delinquencies_24m"] * df["delinquencies_24m"].to_numpy()
        + c["utilization"] * (df["utilization"].to_numpy() - 0.3)
        + c["inquiries_6m"] * df["inquiries_6m"].to_numpy()
        + c["history_months"] * df["history_months"].to_numpy()
        + c["self_employed"] * (df["employment_type"].to_numpy() == "SELF_EMPLOYED")
        + c["shock"] * (df["application_month"].to_numpy() >= SHOCK_FROM_MONTH)
    )
    return np.asarray(z, dtype=float)


def generate(n: int, seed: int) -> pd.DataFrame:
    """Returns n SYNTHETIC applications with a `defaulted` outcome. Same (n, seed), same data."""
    rng = np.random.default_rng(seed)
    group = np.where(rng.random(n) < 0.3, "B", "A")
    income = np.exp(rng.normal(np.log(60_000.0), 0.5, n)) * np.where(group == "B", 0.9, 1.0)
    income = np.clip(income, 10_000.0, 1_000_000.0)
    employment = rng.choice(["SALARIED", "SELF_EMPLOYED", "OTHER"], size=n, p=[0.6, 0.3, 0.1])
    obligations = income * rng.beta(2.0, 6.0, n)
    amount = income * rng.uniform(3.0, 24.0, n)
    tenure = rng.choice([12, 24, 36, 48, 60], size=n)
    rate = rng.uniform(0.10, 0.24, n)
    emi = annuity_emi(amount, rate, tenure.astype(float))
    df = pd.DataFrame(
        {
            "applicant_id": np.arange(n),
            "record_label": SYNTHETIC_LABEL,
            "application_month": rng.integers(0, MONTHS, n),
            "synthetic_group": group,
            "monthly_income": income,
            "monthly_obligations": obligations,
            "employment_type": employment,
            "loan_amount": amount,
            "tenure_months": tenure,
            "annual_rate": rate,
            "emi": emi,
            "history_months": rng.uniform(0.0, 240.0, n),
            "delinquencies_24m": rng.poisson(0.3, n),
            "utilization": rng.beta(2.0, 5.0, n),
            "inquiries_6m": rng.poisson(1.0, n),
        }
    )
    df["dti"] = (df["monthly_obligations"] + df["emi"]) / df["monthly_income"]
    p = 1.0 / (1.0 + np.exp(-_default_logit(df)))
    df["defaulted"] = (rng.random(n) < p).astype(int)
    return df.sort_values(["application_month"], kind="stable").reset_index(drop=True)


AGE_BANDS = ("18-25", "26-35", "36-50", "51+")
REGIONS = ("NORTH", "SOUTH", "EAST", "WEST")


def generate_protected(df: pd.DataFrame, seed: int) -> pd.DataFrame:
    """SYNTHETIC protected attributes for fairness evaluation only, keyed by applicant_id, aligned with df rows."""
    rng = np.random.default_rng(seed + 1)
    n = len(df)
    history_years = df["history_months"].to_numpy() / 12.0
    age = 21.0 + history_years + rng.normal(8.0, 6.0, n)
    band = np.select([age < 26, age < 36, age < 51], AGE_BANDS[:3], AGE_BANDS[3])
    lower_income = df["synthetic_group"].to_numpy() == "B"
    west = rng.random(n) < np.where(lower_income, 0.6, 0.15)
    region = np.where(west, "WEST", rng.choice(REGIONS[:3], size=n))
    gender = rng.choice(["F", "M"], size=n, p=[0.45, 0.55])
    return pd.DataFrame(
        {"applicant_id": df["applicant_id"].to_numpy(), "age_band": band, "gender": gender, "region": region}
    )
