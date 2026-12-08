# Glossary

These are plain-language definitions of terms used across the CredX documents. Example values are fake and are only there to show the format.

| Term | Meaning |
|---|---|
| Account Aggregator | An Indian framework that lets a person share financial data, such as bank statements, from one institution with another through a licensed intermediary, with consent. CredX has no live Account Aggregator integration; it sits behind a provider interface. |
| Account enumeration | Learning whether an account exists from differences in a system's responses. CredX login and password-reset responses are identical for known and unknown emails. |
| ADR (architecture decision record) | A short document recording one significant design decision: its context, the decision, alternatives, consequences and status. CredX ADRs live in docs/adr. |
| Adverse impact ratio | For a group, the rate of favourable recommendations divided by the rate of the most favoured group. Used in fairness evaluation; CredX reports it and never claims a model is fair. |
| Aggregate | A cluster of records changed together through one owning service in one transaction, such as a loan application with its state history. Its invariants always hold after each change. |
| Authority limit | The largest loan amount a user may approve. It is a role attribute checked in the underwriting service; above it, the decision is refused. |
| Blind index | A keyed hash (HMAC) of a sensitive value, such as a PAN, stored next to its encrypted form. It allows exact-match lookups and duplicate detection without decrypting anything. |
| Bootstrap confidence interval | A range for a metric obtained by recomputing it on many random resamples of the test set, showing how much the value could vary. |
| Break-glass access | Emergency, time-boxed access to tenant data by a CredX platform admin. Every grant and every use is audited. Staff level. |
| Brier score | The mean squared difference between predicted probabilities and actual outcomes. Lower is better. |
| Burn rate | How fast an error budget is being consumed relative to the period; a high burn rate triggers an alert before the budget runs out. |
| Business date | A calendar date in the organization's business time zone (Asia/Kolkata by default), used for due dates and DPD. It is distinct from instants, which are stored in UTC. |
| Calibration | Adjusting a model so that its probabilities match observed frequencies: of borrowers given a 5% PD, about 5% should default. |
| Consent artefact | The record of a borrower's consent: its purpose, the data categories it covers, its validity period and how it was captured. In CredX it is immutable once recorded, and processing checks for it first. |
| Consumer group | A named set of Kafka consumers that share a topic's partitions. Each group keeps its own position (offset), so different services can read the same topic independently. |
| CSP (Content-Security-Policy) | A response header that tells the browser which sources of scripts, styles and connections a page may use, limiting the damage of injected scripts. |
| CSRF (cross-site request forgery) | Tricking a logged-in browser into sending a request to another site. CredX requires a custom X-CSRF header on the only routes that use a cookie. |
| Cursor pagination | Paging through a list by passing an opaque marker of the last item seen (here its created_at and id) instead of a page number. It stays correct while rows are being added. |
| Data fiduciary | Under the DPDP Act 2023, the party that decides why and how personal data is processed. For borrower data this is assumed to be the lender. |
| Data processor | A party that processes personal data on behalf of a data fiduciary. CredX is assumed to act as the lender's processor (to be confirmed by legal counsel). |
| Data-encryption key (DEK) | The per-tenant key that encrypts PII fields. It is stored only in wrapped (encrypted) form, unwrapped by the master key at run time. |
| Dead-letter queue (DLQ) | A holding queue for jobs or messages that failed after every allowed retry. Nothing is silently lost; someone investigates them. |
| Delinquency bucket | A DPD range used to group overdue loans, for example 1–30, 31–60, 61–90 and 90+ days. |
| Dossier | The single view and export of everything behind one credit decision: inputs, profile version, policy version, model version, reason codes, human actions and audit events. |
| DPD (days past due) | How many days a loan instalment is overdue. DPD drives delinquency buckets (for example 30+ or 90+) and early-warning signals. |
| DTI (debt-to-income) | The share of a borrower's monthly income already committed to debt repayments. A higher DTI means less room for a new loan. |
| Effectively-once | Messages may be delivered more than once, but each side effect happens once because consumers deduplicate by event id. CredX promises this, not exactly-once delivery. |
| EMI (equated monthly instalment) | The fixed monthly payment that repays a loan's principal and interest over its tenure. |
| Envelope encryption | Encrypting data with a data key, then encrypting that data key with a master key. CredX uses a per-tenant data key for field encryption, wrapped by a master key held in Kubernetes Secrets. |
| Equal-opportunity difference | The difference between groups in the rate at which good borrowers are correctly recommended (true-positive rate). |
| Error budget | The amount of unreliability an SLO allows over a period (for example 0.5% of a month at 99.5%). Spending it pauses risky changes. |
| ETag | A response header carrying a resource's current version. The client sends it back in If-Match so the server can reject a change based on stale data. |
| Expand and contract | A migration pattern that first adds new schema alongside the old, moves the code over, then removes the old schema in a later release, so old and new versions can run together. |
| Gate | The audit at the end of each engineering level. The next level starts only when the gate passes with evidence and no open S0 or S1 findings. |
| Gini | A measure of how well a score separates good borrowers from bad ones. It equals 2 × ROC-AUC − 1, so 0 means no separation. |
| GridFS | MongoDB's way of storing large files as chunks. CredX stores uploaded document bytes in it, behind a FileStorage interface. |
| Half-even rounding | Rounding to the nearest unit, and to the even neighbour when exactly halfway (2.5 becomes 2, 3.5 becomes 4). It avoids the upward bias of always rounding halves up. |
| HKDF | A standard way to derive several keys from one secret. CredX derives each tenant's blind-index key from the blind-index master key and the organization id. |
| HPA (Horizontal Pod Autoscaler) | The Kubernetes feature that adds or removes pod replicas based on a metric such as CPU usage or queue depth. |
| Idempotency key | A unique key the client sends with a request. If the same request is sent again with the same key, the server returns the original result instead of acting twice. |
| IDOR (insecure direct object reference) | Accessing a record by guessing or changing its id without being authorized for it. CredX returns 404 for other tenants' ids. |
| Isolation Forest | An anomaly-detection model that isolates unusual records with random splits; unusual records need fewer splits. |
| Knock-out rule | A policy rule that blocks an application from going forward, or forces a referral, regardless of score. Examples are missing consent or an age outside product limits. In CredX it never produces a final rejection without a human. |
| KRaft | Kafka's built-in consensus mode, which removes the need for a separate coordination service. |
| KS statistic | The Kolmogorov–Smirnov statistic: the largest gap between the score distributions of good and bad borrowers. A larger gap means better separation. |
| LGD (loss given default) | The share of the exposure a lender loses if a borrower defaults. Not modelled by CredX for now; it is out of scope. |
| Liveness probe | A Kubernetes check that a process is alive; failing it restarts the pod. CredX uses GET /healthz. |
| LMS (loan management system) | The lender's system that disburses loans and records repayments. CredX receives booking and repayment events from it and does not move money itself. |
| Maker-checker | A control in which one person (the maker) proposes an action and a different, authorized person (the checker) must approve it before it takes effect. |
| Minor units | The smallest unit of a currency, such as paise for INR (100 paise = 1 rupee). CredX stores money as whole numbers of minor units to avoid rounding errors. |
| Modular monolith | One deployable codebase split into modules with strict boundaries: each module owns its tables and exposes only a service facade. |
| Monotone constraint | A rule forcing a model's output to move in one direction as a feature rises, for example PD never falling as DTI rises. |
| Mutual information | A measure of how much knowing one variable tells you about another. CredX uses it to find features that act as proxies for protected attributes. |
| NBFC (non-banking financial company) | A company registered with the Reserve Bank of India that lends or provides financial services without holding a banking licence. CredX's main customer segment. |
| NetworkPolicy | A Kubernetes rule listing which pods may talk to which. CredX denies by default and allows only the documented paths. |
| Offline and online parity | Training and live scoring compute features with the same code and version, so the model sees the same inputs in both. |
| Optimistic concurrency | Allowing concurrent edits but rejecting a write whose expected version no longer matches the stored version (409 VERSION_MISMATCH), instead of locking rows in advance. |
| Orphan sweeper | A scheduled job that deletes stored files or payloads that no database row references, left behind when a write failed partway. |
| Out-of-time validation | Testing a model on a later time window than it was trained on, for example training on booking months 1–12 and testing on 16–18. This shows how it performs on future borrowers. |
| Override | An underwriter decision that differs from the policy or model recommendation. It needs a written justification and is flagged for review. |
| PAN (Permanent Account Number) | The ten-character Indian tax identifier, for example the fake value ABCDE1234F. CredX stores it encrypted, with a blind index. |
| Partition key | The value that decides which Kafka partition a message goes to. CredX uses the aggregate id, so events for one application or loan stay in order. |
| PD (probability of default) | The estimated chance that a borrower defaults within a set window, for example 90+ DPD within 12 months. |
| PodDisruptionBudget | A Kubernetes rule that keeps a minimum number of replicas running during voluntary disruptions such as node upgrades. |
| PSI (population stability index) | A measure of how much a variable's distribution has shifted between two periods. CredX uses it to detect drift in model inputs and scores. |
| Readiness probe | A Kubernetes check that a pod can serve traffic; failing it removes the pod from the load balancer without restarting it. CredX uses GET /readyz. |
| Reason code | A short, stable code with a plain-language explanation of why an assessment came out as it did, for example HIGH_DTI. Each has a source: policy, scorecard, model or underwriter. |
| Reconciliation (statement) | Checking that a statement's opening balance plus credits minus debits equals its closing balance. A failure marks the profile UNRECONCILED. |
| Reducing balance | An interest method in which each month's interest is charged only on the principal still outstanding, so the interest share of the EMI falls over time. |
| RLS (row level security) | A PostgreSQL feature that filters rows by a policy on every query. CredX uses it as a second line of tenant isolation from SDE-2. |
| Role version (rv) | A counter on each membership, bumped whenever its role or that role's permissions change. Tokens carry it so a downgrade takes effect on the next request. |
| RPO (recovery point objective) | The maximum acceptable data loss, measured in time, after a failure. CredX's target is 15 minutes. |
| RTO (recovery time objective) | The maximum acceptable time to restore service after a failure. CredX's target is 4 hours. |
| Sanction offer | The indicative loan offer generated on approval: amount, rate, tenure and an EMI repayment schedule. CredX does not disburse it. |
| Scorecard | A points-based model that adds up points from borrower attributes into a score, then maps the score to bands and recommendations. |
| Severity class | CredX's finding levels: S0 critical and S1 high block a gate; S2 medium is fixed or accepted with an owner; S3 low is tracked as debt. |
| SHAP | SHapley Additive exPlanations: a method that splits a model's prediction into contributions from each input feature. CredX turns the largest adverse contributions into reason codes. |
| SLI and SLO | A service level indicator is a measured property (such as the share of successful requests); a service level objective is its target. |
| Stalled job | A BullMQ job whose worker stopped renewing its lock (for example after a crash). BullMQ hands it to another worker. |
| Straight-through processing | Approving an application without a human decision. In CredX it is a policy flag that is off by default and can be enabled only at Staff level with RISK_MANAGER approval. |
| STRIDE | A threat-classification scheme: Spoofing, Tampering, Repudiation, Information disclosure, Denial of service and Elevation of privilege. |
| Target leakage | Using information in training that would not have been known at decision time, such as transactions after the application date. It makes a model look better than it is. |
| Tenant | One lender organization using CredX. Every tenant's data is isolated from every other tenant's. |
| Text layer | The machine-readable text inside a PDF. Scanned statements have none and are rejected with NO_TEXT_LAYER, because CredX does not use OCR. |
| Token family | All the refresh tokens that descend from one login through rotation. Reusing any rotated token revokes the whole family. |
| TOTP | Time-based one-time password: a 6-digit code from an authenticator app that changes every 30 seconds, used as CredX's second factor. |
| Transactional outbox | A pattern in which an event is written to an outbox table in the same database transaction as the business change, then published to Kafka by a separate relay. Events are therefore never lost or invented. |
| Trust boundary | A point where data passes between parts of a system with different levels of trust, such as the internet and the ingress. Controls concentrate there. |
| UUIDv7 | A UUID whose first bits encode the creation time, so ids sort roughly by creation order. Used for every CredX primary key. |
| Value object | A small immutable value defined by its content rather than an id, such as Money or BusinessDate, with its own validation rules. |
| Weight of evidence (WoE) | A transformation that replaces each bin of a feature with the log ratio of good to bad borrowers in that bin. It is used to build interpretable logistic-regression scorecards. |
