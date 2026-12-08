# Data processing architecture

This document specifies how CredX turns uploaded statements into normalized transactions and immutable financial profiles, and how all asynchronous work runs on BullMQ safely and fairly across tenants.

- **Source:** derived from blueprint sections 5 and 9 and ADR-004, ADR-006 and ADR-007 in the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:**
  - [05 System architecture](05-system-architecture.md): the process model.
  - [06 Domain model](06-domain-model.md): the Document state machine.
  - [07 Database architecture](07-database-architecture.md).
  - [Financial data architecture](financial-data-architecture.md): money, rounding, DTI.
  - [09 ML architecture](09-ml-architecture.md).
  - [10 Event architecture](10-event-architecture.md).
- **Requirements:** FR-DOC-01 to FR-DOC-05, FR-TXN-01 to FR-TXN-03, FR-FIN-03, FR-FIN-04, NFR-FIN-04, NFR-REL-02, NFR-PERF-02 in [04 Requirements](../product/04-requirements.md).

**Levels:**
- **SDE-1:** stores uploads only.
- **SDE-2:** everything in this document except the SDE-3 queues.
- **Generative models:** none are used anywhere in this pipeline. OCR and image analysis are excluded, and image-only PDFs are rejected.

## Statement pipeline

```mermaid
sequenceDiagram
    participant UI as Web app
    participant API as API process
    participant PG as PostgreSQL
    participant FS as Mongo GridFS
    participant Q as BullMQ (Redis)
    participant W as Worker
    participant PY as Intelligence service
    participant MX as Mongo document_extractions
    UI->>API: POST /borrowers/:id/documents (multipart)
    API->>PG: consents.assertValidConsent(borrower, STATEMENT_ANALYSIS)
    API->>FS: Stream file to GridFS, compute SHA-256 while streaming
    API->>PG: Tx - insert documents row QUEUED with sha256 and storage_ref, audit event
    API->>Q: Add document.process, jobId doc_id_v_version
    API-->>UI: 202 Accepted, status QUEUED
    W->>Q: Take job (per-tenant guard acquired)
    W->>PG: Guarded update to PROCESSING
    W->>FS: Read file bytes
    W->>PY: POST /v1/extract
    PY-->>W: Periods, rows, parser and parserVersion, diagnostics, or NO_TEXT_LAYER
    W->>PY: POST /v1/classify-transactions
    PY-->>W: Clean description, counterparty, category, confidence
    W->>MX: Insert extraction payload (before any PG status change)
    W->>PG: One Tx per statement period - period, transactions, reconciliation result
    W->>PG: Tx - status PROCESSED (or REJECTED), extraction_ref, audit event
    W->>Q: Add profile.build for the borrower
    Note over W,PG: Retryable failure - retry 3x with exponential backoff from 5 s, then FAILED, failed-jobs queue, alert, notify uploader
```

The diagram shows one statement from upload to a queued profile build:
- **Write order:** payload first, then Postgres.
- **Transactions:** one Postgres transaction per statement period.
- **Failure:** the retry and dead-letter path.

**Step rules:**
1. **Consent:** checked before anything is stored. No valid consent returns 422 BUSINESS_RULE_VIOLATION (FR-CON-02).
2. **Storage:** the file goes to GridFS before the Postgres row (ADR-004). A Postgres failure leaves an orphan for the sweeper.
3. **Job id:**
   - **Format:** `doc_{documentId}_v{documentVersion}`. BullMQ job ids must not contain `:`, so underscores separate the parts.
   - **Duplicate enqueue:** enqueueing the same document version twice is a no-op.
   - **Reprocess:** reprocessing moves the document from FAILED to QUEUED, which increments its version and therefore creates a new job. This refines the blueprint rule "job id equals document id", which would make reprocessing a silent no-op because BullMQ keeps finished job ids.
4. **Claim:** the PROCESSING claim is a guarded update (see Worker crash safety).
5. **Statement periods:** each period is inserted in its own Postgres transaction, idempotent on `(statement_period_id, line_no)` (FR-TXN-01).
6. **Unreconciled statements:** an unreconciled period does not fail the job. The document is PROCESSED with `reconciled = false`, and the profile will be UNRECONCILED (NFR-FIN-04).

## Extraction rules

| Rule | Specification | Requirement |
|---|---|---|
| Accepted inputs | PDFs with a text layer, and CSV statement exports. Nothing else. | FR-DOC-01, FR-DOC-03 |
| Image-only PDFs | If no page yields extractable text, the document is REJECTED with failure_reason `NO_TEXT_LAYER`. No OCR is attempted, because OCR is excluded. | FR-DOC-03 |
| Other permanent rejections | `ENCRYPTED_PDF` (password-protected), `PAGE_LIMIT_EXCEEDED`, `UNSUPPORTED_LAYOUT` (no parser finds a transaction table), `CONSENT_REVOKED` | FR-DOC-02 |
| Limits (targets) | At most 200 pages and 20 MB per file. The size is checked at upload; pages are checked before extraction. | FR-DOC-01 |
| Library | pdfplumber (Proposed, OD-02) inside the intelligence service. CSV is parsed with the Python standard library `csv` module. | ADR-007 |
| Parsers | Bank-specific templates are tried first, matched on header text and column layout. A generic column-inference parser is the fallback. The response names the parser used (`template:<bank_code>` or `generic`) and its `parserVersion`. | FR-DOC-05 |
| Parser version | Each parser has a semantic version stored in `document_extractions.parserVersion` and on the statement period. A changed parser never rewrites old extractions; reprocessing creates a new extraction. | NFR-AUD-03 |
| Amount parsing | Amounts are parsed from text into Decimal and converted to integer minor units. Indian digit grouping ("1,23,456.78") and Dr/Cr suffixes are handled. No float is ever used. | FR-TXN-01, NFR-FIN-01 |
| Reconciliation | Per period: opening balance + Σ credits − Σ debits = closing balance. Per row: previous running balance ± amount = this row's running balance, where the statement prints one. **Tolerance: 0 minor units.** The first failing line is recorded in diagnostics. | FR-DOC-05, NFR-FIN-04 |
| Account numbers | Returned to the worker over the internal API. Node stores them as `account_no_enc` and `account_no_bidx` only. They are never logged and never put in Kafka. | NFR-SEC-04 |

## Transaction NLP

All NLP here is conventional: rules, spaCy, NLTK and scikit-learn. A discriminative Transformers classifier is only a candidate (see [09 ML architecture](09-ml-architecture.md)). No generative model and no LLM is used.

1. **Cleaning** (spaCy tokenizer, NLTK and regex):
   - Upper-case to lower-case.
   - Strip reference numbers (runs of 6 or more digits), dates and transaction ids.
   - Strip UPI handles (`name@bank`), keeping the bank suffix as a token.
   - Expand bank abbreviations from a versioned dictionary (`NEFT`, `IMPS`, `ACH`, `ECS`, `POS`, `ATM WDL` and others).
   - Collapse whitespace.

   The result is `description_clean`. The raw description stays in the Mongo extraction payload only.
2. **Counterparty extraction:** a spaCy `EntityRuler` with versioned pattern files for known employers, merchants, utilities, lenders and insurers, plus regex patterns for "SALARY FROM X", "EMI TO X" and similar. Unmatched descriptions get `counterparty = NULL`.
3. **Categorization:**
   1. **Rules first:** high-precision patterns (for example "SALARY", "NACH ... LOAN", "RETURN CHARGES") set the category with `category_source = rule` and confidence 1.
   2. **Then the model:** TF-IDF features (word and character n-grams on `description_clean`, plus direction and amount bucket) with multinomial logistic regression. The output has `category_source = model` and the predicted probability as `category_confidence`.
   3. **Threshold:** below the per-category confidence threshold the category is `UNCATEGORIZED`, for analyst review. Thresholds are set on the validation set at SDE-2 and recorded with the categorizer's version.
4. **Recategorization (FR-TXN-03):**
   - An analyst's change stores the new category with `category_source = manual` and keeps `original_category`, and writes an audit event.
   - Each change also produces a labelled example with provenance (transaction id, analyst id, timestamp, categorizer version that made the original prediction) in a retraining dataset. That dataset is exported by Node; Python never reads the database.

| Category | Meaning |
|---|---|
| SALARY | Credits from an employer |
| BUSINESS_INCOME | Business receipts for self-employed borrowers |
| EMI | Loan instalment debits |
| RENT | Rent paid |
| UTILITIES | Electricity, water, gas, telecom, internet |
| INSURANCE | Insurance premiums |
| TRANSFER_SELF | Transfers between the borrower's own accounts (excluded from income and expense) |
| TRANSFER_OTHER | Transfers to or from other people |
| CASH_WITHDRAWAL | ATM and counter withdrawals |
| CASH_DEPOSIT | Cash deposits |
| BOUNCE_CHARGE | Return or bounce charges on cheques, NACH or ECS |
| BANK_CHARGE | Other bank fees |
| GAMBLING | Betting and gaming merchants |
| INVESTMENT | Mutual funds, deposits, securities |
| REFUND | Refunds and reversals |
| OTHER | Known but not one of the above |
| UNCATEGORIZED | Below the confidence threshold; awaiting analyst review |

## Financial profile build

`profile.build` creates a new immutable profile version for a borrower from all of their PROCESSED statement documents (FR-FIN-03, FR-FIN-04). Money rules, rounding and dates follow [Financial data architecture](financial-data-architecture.md).

**Definitions:**
- **as_of:** the business date of the build.
- **W:** the 6 complete calendar months before as_of.
- **Covered month:** a month in W fully covered by at least one statement period.
  - Uncovered months are excluded from every figure and listed as coverage gaps.
  - With fewer than 3 covered months, the profile is flagged `INSUFFICIENT_HISTORY` and assessments on it recommend REFER.
- **Transfers:** TRANSFER_SELF transactions are excluded from every income and expense figure.

| Field | Formula |
|---|---|
| monthly_income_median_minor | For each covered month m: I_m = Σ credits with category SALARY or BUSINESS_INCOME. The value is the median of I_m over covered months; for an even count, the mean of the two middle values, rounded half-even to the minor unit. A covered month with no income counts as 0. |
| income_cv | Population standard deviation of I_m divided by the mean of I_m, rounded half-even to 4 decimal places. NULL with reason `INCOME_ZERO` when the mean is 0. |
| expense_by_category (in the Mongo analysis) | For each debit category c: Σ debits in c over covered months, divided by the number of covered months, rounded half-even. |
| net_cash_flow (monthly series and average) | Per covered month: Σ credits − Σ debits (excluding TRANSFER_SELF); the average over covered months is rounded half-even. |
| avg_balance_minor | Mean of end-of-day balances over every day of the covered months. A day's balance is the running balance after its last transaction, carried forward on days without transactions. Rounded half-even. Signed: overdraft accounts can be negative. |
| min_balance_minor | Minimum end-of-day balance over the covered months (signed). |
| bounce_count | Count of BOUNCE_CHARGE transactions in the covered months. |
| monthly_obligations_minor | Recurring EMI debits, plus declared obligations on the borrower that were not detected. A debit is recurring EMI when it is category EMI with the same counterparty (or, if NULL, the same cleaned description) in at least 3 covered months, with amounts within 2% of each other. Each recurring obligation counts once, at its latest amount. |
| dti (profile) | monthly_obligations_minor ÷ monthly_income_median_minor, rounded half-even to 4 decimal places (`NUMERIC(7,4)`). This is the existing-obligations ratio: the profile belongs to a borrower, not an application, so it has no proposed EMI. When income is 0 it is NULL with reason `DTI_UNDEFINED`. The application-level DTI including the proposed EMI is computed by the assessment, as defined in [Financial data architecture](financial-data-architecture.md). |
| reconciled | True only if every statement period that contributes to the covered months is reconciled; otherwise the profile is UNRECONCILED (NFR-FIN-04). |
| input_document_ids, analysis_ref, analysis_sha256, analysis_version, code_version | Provenance (NFR-AUD-03). The analysis payload is written to Mongo first, then the profile row with its hash. |

**Versioning and deduplication:**
- **Versions:** profiles are never updated. A new build creates version n+1.
- **Job id:** `profile_{borrowerId}_{inputsHash}`, where `inputsHash` is the SHA-256 of the sorted input document ids and versions. Two builds with the same inputs therefore produce one job.

## BullMQ queue catalogue

**Defaults (apply unless a row says otherwise):**
- **Attempts and backoff:** 3 attempts, exponential backoff starting at 5 seconds (5, 10, 20 seconds).
- **Stalled-job detection:** lock duration 30 seconds, `maxStalledCount` 1.
- **Retention:** completed jobs are removed after 24 hours.
- **Final failure:** the job is copied to the **`failed-jobs`** queue with its queue name, job id, sanitized data (ids only, never PII), error class and message, and attempt count. An alert is raised.

**Job timeouts:**
- Open-source BullMQ has no built-in job timeout. Each processor enforces its own timeout with an `AbortController` and throws a retryable `JobTimeoutError`.
- Concurrency values are per worker replica and are **initial targets**, to be tuned with SDE-3 measurements.

| Queue | Job id (dedupe key) | Producer | Processor | Concurrency | Attempts | Backoff | Timeout | Idempotency rule | On final failure (what users see) | Level |
|---|---|---|---|---|---|---|---|---|---|---|
| document.process | `doc_{documentId}_v{version}` | API (upload, reprocess) | worker: documents | 4 (and at most 4 per tenant) | 3 | exp 5 s | 5 min | Guarded claim; extraction unique (organizationId, documentId, parserVersion); transactions unique (statement_period_id, line_no) | Document FAILED with PROCESSING_ERROR; uploader notified "Statement could not be processed; retry or contact support"; failed-jobs and alert | SDE-2 |
| profile.build | `profile_{borrowerId}_{inputsHash}` | worker (after PROCESSED); API (manual build) | worker: financial-analysis | 4 | 3 | exp 5 s | 2 min | Unique (organization_id, borrower_id, version) on financial_profiles; analysis unique (organizationId, borrowerId, profileVersion) | Previous profile stays current; analyst notified "Profile could not be built"; failed-jobs and alert | SDE-2 |
| assessment.run | `assess_{applicationId}_v{applicationVersion}` | API (submit, manual re-run) | worker: credit-assessment | 8 | 3 | exp 5 s | 60 s | Guarded update SUBMITTED to IN_ASSESSMENT; one assessment per (application, version); case creation in a second transaction is protected by the one-open-case unique index | Application returns to SUBMITTED; analyst notified "Assessment failed"; failed-jobs and alert | SDE-2 |
| report.generate | `report_{reportJobId}` | API (POST /reports) | worker: reporting | 2 | 3 | exp 5 s | 10 min | report_jobs status guarded; file written before the row is marked ready | report_jobs status FAILED; requester notified (FR-RPT-02) | SDE-2 |
| notification.send | `notif_{notificationId}` | Any module (in its transaction) | worker: notifications | 16 | 3 | exp 5 s | 30 s | notifications row is created in the producer's transaction; send marks delivered_at, guarded | In-app notification remains visible; email delivery marked failed; failed-jobs and alert | SDE-2 |
| consent.purge | `purge_{consentId}` | consents (revoke, expiry) | worker: consents and documents | 2 | 3 | exp 5 s | 15 min | Deleting an already deleted file or payload is a no-op; progress recorded in consent_events | Purge incomplete; operations alert (retention obligation at risk); purge retried by the next maintenance run | SDE-2 |
| outbox.relay | repeatable, key `outbox-relay` (every 1 s, target) | worker scheduler | worker: platform outbox | 1 per replica (replicas safe through SKIP LOCKED) | Repeatable (next tick) | none | 30 s | `SELECT ... FOR UPDATE SKIP LOCKED`; published_at set only after the broker acknowledges | Alert when the oldest unpublished row is older than 60 s (target); no user-visible effect except delayed reports | SDE-3 |
| portfolio.dpd | `dpd_{organizationId}_{businessDate}` | Scheduler, daily per organization at 01:00 business time (target) | worker: portfolio | 2 | 3 | exp 5 s | 15 min | Upsert of DPD snapshot per (loan, business date); signals unique (organization_id, loan_id, signal_type, detected_on) | Dashboard shows the last successful business date; alert | SDE-3 |
| model.drift | `drift_{modelVersionId}_{businessDate}` | Scheduler, daily | worker: models (statistics from inference_records; PSI computed in Node or by a Python batch job, decided at SDE-3) | 1 | 3 | exp 5 s | 30 min | model_metrics unique (model_version_id, metric, business_date) | No drift result for that day; alert (FR-ML-03) | SDE-3 |
| batch.rescore | `rescore_{batchId}` | API (risk manager) or scheduler | worker: credit-assessment, writing scoring requests to the outbox in chunks of 500 | 1 | 3 | exp 5 s | 30 min per chunk | Batch progress row records the last chunk; outbox rows are unique per (batch, subject) | Batch status FAILED with progress shown; risk manager notified | SDE-3 |

**Additional scheduled job:**
- **Queue:** `maintenance` (added CX-A.04, SDE-2).
- **Repeatable jobs:** the orphan sweeper (nightly), the stuck-document sweep (every 5 minutes, target), condition, offer and consent expiry (daily per organization), and the refresh-token purge (daily).
- **Behaviour:** each job is idempotent and has the default retry and failed-jobs behaviour.

## Per-tenant fairness guard

Open-source BullMQ has no per-group concurrency, so one tenant uploading 500 statements could starve every other tenant. CredX adds a Redis-based per-organization concurrency guard, **designed here and implemented at SDE-2**.

1. **Limit:** each guarded queue has a per-tenant limit. Initial targets: `document.process` 4, `profile.build` 4, `report.generate` 1.
2. **Acquiring a slot:**
   - Before doing work, the processor runs an atomic Lua script on the sorted set `conc:{queue}:{orgId}`. It removes expired members, then adds `jobId` with score `now + leaseMs` only if the set size is below the limit.
   - The lease equals the job timeout plus 30 seconds, so a crashed worker's slot frees itself.
3. **No slot:** the processor calls `job.moveToDelayed(now + base + random jitter)` (base 2 seconds, jitter up to 3 seconds; targets) and throws BullMQ's `DelayedError`. This does not consume an attempt.
4. **Releasing:** the slot is released (`ZREM`) in a `finally` block after the job ends.
5. **Monitoring:** a metric records guard delays per tenant (NFR-OBS-01, SDE-3), so starvation is visible.

## Worker crash safety

No job is lost, and no job takes effect twice (NFR-REL-02):

1. **Stalled-job detection.** BullMQ holds a lock per active job, renewed while the worker is alive. If the worker dies, the lock expires after 30 seconds, and another worker picks the job up and retries it. After `maxStalledCount` the job fails into the normal retry and failed-jobs path.
2. **Guarded status updates.**
   - Every status change is `UPDATE ... SET status = :next WHERE id = :id AND status = :expected` (plus `version` where relevant). If no row changes, the job ends as a no-op.
   - The document claim is `WHERE status = 'QUEUED' OR (status = 'PROCESSING' AND processing_attempt < :attempt)`. A retry can re-claim, but a duplicate delivery of the same attempt cannot.
3. **Idempotent writes.** Every insert a job performs has a unique key (see the catalogue), so a retry after a partial success hits the constraint and continues rather than duplicating.
4. **Payload first.** Mongo payloads are written before the Postgres row that references them. A crash in between leaves only an orphan, which the sweeper removes.
5. **Side effects through the outbox or notifications table.** Messages and notifications are rows written in the same transaction as the change, then delivered by their own jobs. A crash never sends a message about a change that rolled back.

Together these mean a job may run more than once, but its effects happen once.

## Tests required by this design

| Test | Level | What it proves |
|---|---|---|
| NO_TEXT_LAYER detection | SDE-2 | An image-only PDF fixture ends REJECTED with NO_TEXT_LAYER; no transactions are stored (FR-DOC-03) |
| Reconciliation with tolerance 0 | SDE-2 | A fixture off by one paisa gives reconciled = false and an UNRECONCILED profile (FR-DOC-05, NFR-FIN-04) |
| Worker crash mid-job | SDE-2 | Killing the worker during document.process leads to exactly one statement period and one set of transactions after the retry (NFR-REL-02) |
| Failed-jobs routing | SDE-2 | A job that fails 3 times lands in failed-jobs, raises an alert, and sets the user-visible failure state |
| Duplicate enqueue | SDE-2 | Adding document.process twice for the same document version creates one job |
| Per-tenant guard | SDE-2 | With 10 jobs for tenant A and 1 for tenant B, tenant B's job starts while at most 4 of A's run |
| Profile golden test | SDE-2 | A fixture statement reproduces every profile field exactly (FR-FIN-03) |
| Recategorization provenance | SDE-2 | A manual change keeps original_category and creates a labelled example with provenance (FR-TXN-03) |

## Performance targets

| Requirement | Target | How it will be measured |
|---|---|---|
| NFR-PERF-02 | Target: a 12-month, 50-page statement processed with p95 under 2 minutes with 4 workers | SDE-3 benchmark: upload a synthetic 50-page statement repeatedly under load and compute p95 of (documents PROCESSED time − upload time) from audit and job timestamps. The report states hardware, data and limitations. |

## Related ADRs

- [ADR-0004](../adr/0004-postgres-system-of-record-mongo-payloads.md): PostgreSQL system of record, MongoDB payloads
- [ADR-0007](../adr/0007-text-layer-pdf-and-csv-only.md): Text-layer PDF and CSV only
- [ADR-0008](../adr/0008-bullmq-first-kafka-at-sde3-via-outbox.md): BullMQ first, Kafka at SDE-3 via outbox
