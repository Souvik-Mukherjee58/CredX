# Financial data architecture

This document fixes how CredX represents, calculates, dates and protects financial data from the database to the JSON response.

- **Source:** derived from blueprint sections 4, 6 and 7 and ADR-003 in the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:** [07 Database architecture](07-database-architecture.md), [06 Domain model](06-domain-model.md), [08 API architecture](08-api-architecture.md).
- **Requirements:** NFR-FIN-01 to NFR-FIN-07, FR-FIN-01 to FR-FIN-04, NFR-AUD-02, NFR-AUD-03 in [04 Requirements](../product/04-requirements.md).

## Money representation

| Layer | Representation | Rule |
|---|---|---|
| PostgreSQL | `<name>_minor BIGINT` plus `currency CHAR(3)` | Whole minor units (paise for INR). `CHECK (<name>_minor >= 0)` where negatives make no sense. |
| MongoDB payloads | Decimal string of minor units, for example `"12345678"` | Never BSON double. |
| Node services | `{ amountMinor: BigInt, currency }`, manipulated only through `money.js` (in `packages/contracts`) backed by decimal.js | Never `Number`, `parseFloat`, `Math.round` or `toFixed` on money. A lint rule and tests guard this (ADR-003). |
| JSON (API and jobs) | `{ "amountMinor": "50000000", "currency": "INR" }` | amountMinor is a string, because JavaScript numbers lose precision above 2^53. Validated by the shared Zod `Money` schema with pattern `^[0-9]+$` (non-negative at SDE-1). |
| Python service | `decimal.Decimal` from the string; never float for money | Results are returned as minor-unit strings. |
| Display (web) | Formatted from the string with the Indian digit grouping (for example ₹5,00,000.00) by `money.js` | Display formatting never feeds back into calculation. |

**Precision of `money.js` and decimal.js:**
- **Configuration:** decimal.js runs with 40 significant digits for intermediate values.
- **Rounding:** happens only at the points named in the rounding policy below. Intermediate values are never rounded.
- **Coverage:** `money.js` has 100% line coverage (NFR-MNT-01).

## Currency handling

- **One currency per organization.** Each organization has one operating currency, INR by default (OD-05). It becomes immutable when the first loan product or borrower is created, because their amounts are in it, and at the latest with the first application (`financial_settings_locked_at`, FR-ORG-02, NFR-FIN-05).
- **Currency travels with the amount.** Every money column has a currency column in the same row, and every money JSON object carries its currency.
- **Cross-currency arithmetic is an error.** `money.add(a, b)` throws when the currencies differ, and the API maps an unexpected currency to 422 BUSINESS_RULE_VIOLATION.
- **Product and application currency** must equal the organization currency (service check).
- **Multi-currency is out of scope.** There is no FX conversion, no multi-currency portfolio and no currency other than the organization's.

## Rounding policy

One policy applies everywhere: `ROUND_HALF_EVEN` to the minor unit (NFR-FIN-02). The Python service uses the same mode (`decimal.ROUND_HALF_EVEN`).

**EMI and amortization (reducing balance, FR-FIN-01):**

1. **Inputs:** principal P in minor units; annual rate R as a decimal; tenure n in months (n ≥ 1).
2. **Monthly rate:** r = R / 12, unrounded.
3. **EMI:** EMI = P × r × (1 + r)^n / ((1 + r)^n − 1), rounded half-even to the minor unit. When r = 0, EMI = P / n, rounded half-even to the minor unit.
4. **Instalments 1 to n − 1:**
   - Interest_k = Balance_{k−1} × r, rounded half-even to the minor unit.
   - Principal_k = EMI − Interest_k.
   - Balance_k = Balance_{k−1} − Principal_k.
   - Balance_0 = P.
5. **Final instalment n:**
   - Interest_n = Balance_{n−1} × r, rounded half-even.
   - Principal_n = Balance_{n−1}.
   - Instalment_n = Principal_n + Interest_n.
   - The final instalment therefore absorbs the residual, so total principal equals P exactly.
6. **Total interest:** the sum of Interest_k.
7. **Identities, checked by the golden tests:**
   - Σ Principal_k = P.
   - Σ Instalment_k = P + Total interest.

**Other rounding points:**
- **Fees:** fee = amount × processing_fee_rate, rounded half-even to the minor unit, plus the flat fee.
- **DTI:** rounded half-even to 4 decimal places.

### Golden examples

These values were computed with Python's standard-library `decimal` module (precision 50, `ROUND_HALF_EVEN`) during CX-A.03. They become the first golden-file cases for FR-FIN-01 at SDE-1. Rupee values are shown for readability; tests compare minor units.

| Case | Principal | Annual rate | Tenure | EMI | Total interest | Total paid | Final instalment | Adjustment vs EMI |
|---|---|---|---|---|---|---|---|---|
| G1 | ₹5,00,000.00 (50000000 paise) | 14.5% | 36 months | ₹17,210.49 | ₹1,19,577.58 | ₹6,19,577.58 | ₹17,210.43 (principal ₹17,004.95, interest ₹205.48) | −6 paise |
| G2 | ₹1,00,000.00 (10000000 paise) | 0% | 12 months | ₹8,333.33 | ₹0.00 | ₹1,00,000.00 | ₹8,333.37 (principal ₹8,333.37) | +4 paise |
| G3 | ₹2,50,000.00 (25000000 paise) | 24% | 6 months | ₹44,631.45 | ₹17,788.72 | ₹2,67,788.72 | ₹44,631.47 (principal ₹43,756.34, interest ₹875.13) | +2 paise |

G3 full schedule:

| # | Instalment | Principal | Interest |
|---|---|---|---|
| 1 | ₹44,631.45 | ₹39,631.45 | ₹5,000.00 |
| 2 | ₹44,631.45 | ₹40,424.08 | ₹4,207.37 |
| 3 | ₹44,631.45 | ₹41,232.56 | ₹3,398.89 |
| 4 | ₹44,631.45 | ₹42,057.21 | ₹2,574.24 |
| 5 | ₹44,631.45 | ₹42,898.36 | ₹1,733.09 |
| 6 | ₹44,631.47 | ₹43,756.34 | ₹875.13 |

All three cases satisfy both identities: Σ principal = P, and Σ instalments = P + total interest. The G2 schedule is 11 instalments of ₹8,333.33 and a final ₹8,333.37.

## Ratios

**DTI (debt-to-income), used from SDE-2 in profiles and assessments:**

DTI = (existing monthly obligations + proposed EMI) / verified monthly income

| Input | Exact definition |
|---|---|
| Verified monthly income | Median, over the last 6 complete calendar months before the profile's `as_of` business date, of each month's total credits categorized as income (salary or business income). A month with no income credits counts as zero. |
| Existing monthly obligations | Sum of recurring EMI debits detected in the same 6 months (recurring obligations in `financial_analyses`), plus declared obligations on the application that were not detected. Each obligation counts once, at its latest monthly amount. |
| Proposed EMI | EMI of the requested amount, rate and tenure, using the rounding policy above. Where the rate is not yet fixed, the product's maximum annual rate is used (conservative). |

- **Storage:** `NUMERIC(7,4)`. The exact ratio is first rounded half-even to 4 decimal places. If the **rounded** value is 1000.0000 or more, 999.9999 is stored with the reason code `DTI_CAPPED`; otherwise the rounded value is stored (rule corrected CX-A.R06, PA-F-10).
- **Division by zero:** if verified monthly income is zero, DTI is not computed. The profile records reason code `DTI_UNDEFINED`, and the assessment is forced to REFER (FR-UW-07: never an automatic decline). The same holds for a declared monthly income of zero: the score has flags `POLICY_ONLY` and `DTI_UNDEFINED`, and no model scores it.
- **Profile versus assessment:** a financial profile belongs to a borrower, not an application. Its stored `dti` is therefore the existing-obligations ratio, with proposed EMI = 0. The assessment computes and stores the full DTI above for the specific application ([Data processing architecture](data-processing-architecture.md)).
- **SDE-1 calculator cap (CX-A.R03, corrected CX-A.R06, PA-F-10):** `POST /calculations/dti` rounds the exact ratio half-even to 4 places first. If the rounded value is 1000.0000 or more, it returns `"dti": "999.9999"` with `"capped": true`; otherwise it returns the rounded value with `"capped": false`. `capped` is always present.
  - **Why a cap, not 422:** it matches the storage rule above, and the request itself is valid.
  - **Exact rule:** the cap is decided on the rounded value, not the exact ratio. An exact ratio of 999.99995 or more rounds to 1000.0000, so it is capped (D4). Without this rule the response would break the `^[0-9]{1,3}\.[0-9]{4}$` pattern and overflow `NUMERIC(7,4)`.

  | Case | Monthly income | Obligations | Proposed EMI | Exact ratio | Returned dti | capped |
  |---|---|---|---|---|---|---|
  | D1 | 5000000 paise (₹50,000) | 1500000 paise | 1721049 paise (G1 EMI) | 0.6442098 | "0.6442" | false |
  | D2 | 100 paise (₹1.00) | 10000000 paise | none | 100000 | "999.9999" | true |
  | D3 | 3000000 paise | 0 | none | 0 | "0.0000" | false |
  | D4 | 100000 paise (₹1,000) | 99999996 paise | none | 999.99996 (rounds to 1000.0000) | "999.9999" | true |

  These values were computed with Python's standard-library `decimal` module, using half-even rounding to 4 places and capping on the rounded value. D1 to D4 were recomputed in CX-A.R06; the output is in `docs/evidence/phase-a/remediation/CX-A.R06-verification.txt`.
- **SDE-1 calculator (FR-FIN-02):** the stateless `POST /calculations/dti` uses declared income and declared obligations supplied by the caller, plus an optional proposed EMI. Income of zero or less returns 400 VALIDATION_FAILED, because the calculator has no profile to flag.

## Dates and time zones

- **Instants** (created_at, decided_at, event times) are `TIMESTAMPTZ`, stored and transported in UTC as ISO 8601 with `Z`.
- **Business dates** (due dates, statement dates, DPD days, condition deadlines, offer validity) are `DATE` values in the organization's business time zone (Asia/Kolkata by default). They are produced only by `dates.js` from an instant plus the organization's IANA zone (NFR-FIN-06).
  - **Example:** 2026-01-31T19:00:00Z is business date 2026-02-01 in Asia/Kolkata (UTC+05:30).
- **DPD** for a loan on business date D = D − (due date of the earliest unpaid or partly paid instalment), in calendar days. It is 0 if nothing is overdue. Delinquency buckets are 0, 1–30, 31–60, 61–90 and 90+ days (FR-PF-02, SDE-3).
- **Schedule due dates:**
  - **Rule:** instalment k falls on the same day-of-month as the first due date, k − 1 months later. The first due date comes from the LMS booking event.
  - **Short months:** where that day does not exist in a month, the due date is the month's last day (for example 31 January, then 28 or 29 February).
- **Daily jobs** (DPD, expiry of conditions, consents and offers) run per organization at a fixed business-time hour and use that organization's business date. They never use the server's local date.

## Immutability

| Record | Mechanism | Requirement |
|---|---|---|
| audit_events, application_state_history, consent_events, repayment_events, inference_records | Append-only trigger | NFR-AUD-02 |
| Financial profiles, credit assessments | Immutable rows (update trigger); recomputation creates a new version | FR-FIN-04, FR-ASM-01 |
| Published policy versions | Status ACTIVE or RETIRED rejects edits | FR-POL-02 |
| Transactions | Amount, date and direction are never updated after ingest; recategorization keeps `original_category` and writes an audit event | FR-TXN-03 |
| Consents | Captured terms never change; status changes are appended to consent_events | FR-CON-01 |

## Idempotency and duplicate prevention

| Operation | Mechanism | Requirement |
|---|---|---|
| Financial or state-changing POST (SDE-2) | `Idempotency-Key` header stored in `idempotency_keys` for 24 hours with the request hash; a replay returns the stored response | NFR-FIN-03 |
| Document upload | Unique (organization_id, borrower_id, sha256), returning 409 DUPLICATE | FR-DOC-01 |
| Borrower PAN | Partial unique on pan_bidx per tenant, returning 409 DUPLICATE | FR-BOR-02 |
| Document processing job | BullMQ jobId `doc_{documentId}_v{version}`; guarded status update ([Data processing architecture](data-processing-architecture.md)) | FR-DOC-02 |
| Transactions ingest | Unique (statement_period_id, line_no) | FR-TXN-01 |
| LMS events | Unique (organization_id, loan_id, external_event_id) | FR-PF-01 |
| Underwriting case creation | Partial unique: one open case per application | FR-UW-01 |
| Kafka consumers (SDE-3) | Processed-event table keyed by event id | NFR-REL-03 |

## Reconciliation

1. **Statement balance identity** (FR-DOC-05, NFR-FIN-04): for each statement period, opening balance + Σ credits − Σ debits = closing balance, exactly in minor units.
   - **Running balances:** each transaction's running balance (where the statement provides one) must equal the previous balance plus or minus its amount. The first failing line is recorded in the parser diagnostics.
   - **On failure:** `reconciled = false` and the profile is UNRECONCILED, which can never yield an APPROVE recommendation.
2. **Schedule sum identity** (FR-FIN-01, FR-UW-06): Σ principal = loan amount, and Σ instalments = loan amount + total interest. Checked whenever a schedule or sanction offer is generated. A failure is a 500 INTERNAL_ERROR and an S0 defect, and the schedule is never stored.
3. **LMS facts versus CredX schedule** (SDE-3): repayment events are compared with the stored schedule. Differences raise a reconciliation alert; they are not silently adjusted.

## Data provenance

Every derived figure traces back to its inputs (NFR-AUD-03):

| Derived record | Stores |
|---|---|
| Statement period and transactions | document_id, line_no, extraction_ref, parser and parserVersion |
| Financial profile | input_document_ids, analysis_ref, analysis_sha256, analysis_version, code_version (git commit of the API image) |
| Credit assessment | application_id, profile_id (version), policy_version_id, model_version_id, reason dictionary version |
| Inference record | model_version_id, feature_vector_sha256, feature definitions version |
| Sanction offer and schedule | application_id, assessment id, rounding policy version |

**Code version:** each record also stores the code version (git SHA) of the process that produced it. The dossier can therefore show exactly which code produced which number (NFR-AUD-01).

## Retention links

- Raw documents (GridFS files and extraction payloads) follow NFR-PRIV-01. They are deleted 180 days after a final decision unless the tenant policy overrides it. These periods are placeholders, to be confirmed with each tenant's legal advice before Staff level.
- Derived data (profiles, assessments, decisions, audit events) is kept 8 years for audit (configurable).
- Consent revocation schedules the purge of raw documents and derived data per the retention policy (FR-CON-03). Decision records and audit events stay as the policy allows.
- Offboarding an organization follows the same policy (FR-ORG-03).

## Related ADRs

- [ADR-0003](../adr/0003-money-as-integer-minor-units.md): Money as integer minor units
