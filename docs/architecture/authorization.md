# Authorization

This document specifies what each user may do: the single permission catalogue, roles, authority limits, maker-checker, overrides, PII unmasking and platform administration.

- **Part of:** the [security architecture](11-security-architecture.md). Derived from blueprint section 10 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Consistency:** consistent with the [permission matrix](../product/03-roles-and-workflows.md) and the [endpoint catalogue](08-api-architecture.md).
- **Requirements:** FR-IAM-07, FR-IAM-08, FR-IAM-11, FR-IAM-12, FR-UW-03 to FR-UW-05, FR-UW-07, FR-ORG-04, FR-ORG-06, NFR-SEC-04.

## Permission catalogue

This is the single list of permission strings. In code it lives in `packages/contracts` (one catalogue file), shared by the API and the web app.

**Format and rules:**
- **Format:** `resource:action`, lower-case kebab.
- **Consistency:** every route in the endpoint catalogue names one of these permissions, or is public, session-only or integration-key.
- **Matrix:** every row of the permission matrix appears here.
- **Unknown strings:** any other string is rejected when a custom role is saved (FR-IAM-08).

| Permission | Description | Level | Used by (endpoints) |
|---|---|---|---|
| org:read | Read the current organization's settings | SDE-1 | GET /organizations/current |
| org:update | Change organization settings | SDE-1 | PATCH /organizations/current |
| users:read | List members | SDE-1 | GET /users |
| users:invite | Invite users | SDE-1 | POST /auth/invitations |
| users:manage | Change roles, deactivate and reactivate members (and POST /users, pending OD-14) | SDE-1 | POST /users, PATCH /users/{id}/role, POST /users/{id}/deactivate, POST /users/{id}/reactivate |
| borrowers:read | Read and search borrowers (PII masked) | SDE-1 | GET /borrowers, GET /borrowers/{id}, POST /borrowers/search |
| borrowers:write | Create, update, soft-delete borrowers | SDE-1 | POST /borrowers, PATCH /borrowers/{id}, DELETE /borrowers/{id} |
| pii:read | See unmasked PAN, phone and account numbers | SDE-1 | `unmask=true` on GET /borrowers/{id} (and, from SDE-2, on transaction and bank account reads) |
| consents:manage | Record and revoke consent | SDE-2 | POST /borrowers/{id}/consents, POST /consents/{id}/revoke |
| documents:read | Read document metadata, content and extracted transactions | SDE-1 | GET /borrowers/{id}/documents, GET /documents/{id}, GET /documents/{id}/content, GET /documents/{id}/transactions (SDE-2) |
| documents:write | Upload and reprocess documents | SDE-1 | POST /borrowers/{id}/documents, POST /documents/{id}/actions/reprocess (SDE-2) |
| transactions:recategorize | Change a transaction's category | SDE-2 | PATCH /transactions/{id}/category |
| profiles:read | Read financial profiles | SDE-2 | GET /financial-profiles/{id} |
| profiles:create | Build a financial profile | SDE-2 | POST /borrowers/{id}/financial-profiles |
| products:read | Read loan products | SDE-1 | GET /loan-products |
| products:manage | Create and change loan products | SDE-1 | POST /loan-products, PATCH /loan-products/{id} |
| applications:read | Read applications and their history | SDE-1 | GET /loan-applications, GET /loan-applications/{id}, GET /loan-applications/{id}/history |
| applications:write | Create and edit DRAFT applications | SDE-1 | POST /loan-applications, PATCH /loan-applications/{id} |
| applications:create | Alias of applications:write, pending OD-10; assigned to no route | SDE-1 | none (the blueprint's middleware example only) |
| applications:submit | Submit and withdraw applications | SDE-1 | POST /loan-applications/{id}/actions/submit, POST /loan-applications/{id}/actions/withdraw |
| calculations:use | Use the EMI and DTI calculators | SDE-1 | POST /calculations/emi, POST /calculations/dti |
| dashboard:read | Read the dashboard | SDE-1 | GET /dashboard/summary |
| policies:read | Read policies and versions (proposed, OD-10) | SDE-2 | GET /policies, GET /policies/{id}/versions |
| policies:manage | Create and edit policy drafts | SDE-2 | POST and PATCH /policies and /policies/{id}/versions |
| policies:publish | Publish or retire a policy version | SDE-2 | POST /policies/{id}/versions/{v}/actions/publish |
| assessments:run | Run or re-run an assessment; batch reassessment | SDE-2 | POST /loan-applications/{id}/assessments |
| assessments:read | Read assessments | SDE-2 | GET /assessments/{id} |
| underwriting:read | See the case queue and case evidence (proposed, OD-10) | SDE-2 | GET /underwriting/cases |
| underwriting:claim | Claim an open case | SDE-2 | POST /underwriting/cases/{id}/claim |
| underwriting:assign | Assign or reassign a claimed case, or return it to the queue | SDE-2 | POST /underwriting/cases/{id}/assign, GET /underwriting/assignees |
| underwriting:decide | Decide a case within the authority limit | SDE-2 | POST /underwriting/cases/{id}/decisions |
| underwriting:approve-as-checker | Approve a maker's above-threshold decision | SDE-2 | POST /underwriting/cases/{id}/checker-approve |
| underwriting:return | Return a case to its maker | SDE-2 | POST /underwriting/cases/{id}/checker-return |
| audit:read | Read audit events, verify the chain, read dossiers | SDE-2 | GET /audit-events, GET /audit-events/verify, GET /loan-applications/{id}/dossier |
| reports:create | Request CSV reports | SDE-2 | POST /reports |
| reports:read | Read and download reports | SDE-2 | GET /reports/{id} |
| portfolio:read | Read portfolio loans, signals and segments | SDE-3 | GET /portfolio/loans, GET /portfolio/signals, GET /portfolio/segments |
| models:read | Read model versions and metrics | SDE-3 | GET /models, GET /models/{id}/metrics |
| models:approve | Approve, reject or retire model versions | SDE-3 (enforced Staff) | POST /models/{id}/actions/approve |

**Routes that use no catalogue permission:**
- **Public:** register-organization, login, refresh (cookie), invitations/accept, password-reset, password-reset/confirm, mfa/challenge (with an mfaToken).
- **Session-only** (any authenticated member, acting on themselves): logout, logout-all, password change, mfa/enroll, mfa/verify.
- **Integration key:** POST /integrations/lms/events.

**Platform catalogue (Staff)** is separate. It is never assignable to a tenant role, and tenant roles can never hold it:

| Permission | Description |
|---|---|
| platform-tenants:read | List organizations and their status (no tenant data) |
| platform-tenants:manage | Suspend, reactivate, start offboarding |
| platform-break-glass:request | Request time-boxed tenant-data access |
| platform-break-glass:approve | Approve another platform admin's request |

## Roles

- **System roles:** ORG_OWNER, ORG_ADMIN, CREDIT_ANALYST, UNDERWRITER, SENIOR_UNDERWRITER, RISK_MANAGER and AUDITOR.
  - They are shared reference data, inserted by migration.
  - Their exact permission sets are the [permission matrix](../product/03-roles-and-workflows.md).
  - PLATFORM_ADMIN is not a tenant role; it uses the platform catalogue.
- **Custom roles (SDE-2, FR-IAM-08):** an organization can build roles from catalogue permissions. Rules:
  1. **No escalation:** a user can create, edit or assign only roles whose permissions are a subset of their own. ORG_ADMIN therefore cannot create a role holding `policies:publish`.
  2. **ORG_OWNER:** can be granted only by an ORG_OWNER, and the last active owner cannot be removed (FR-ORG-05).
  3. **Role version:** a role change bumps role_version for every membership holding that role (FR-IAM-11).

### Granting system roles (SDE-1)

Added CX-A.R01, closing PA-F-02 (FR-IAM-12). The blueprint (section 10) lists key permissions per role but not who may grant which role. This table refines it, and relates to the permission-naming decision OD-10.

**Where grants happen:** a grant is any request that gives, changes or removes a system role:
- `POST /auth/invitations` (the `role` in the body);
- `POST /users`, while OD-14 is undecided. It creates an invitation and follows the same table (extended CX-A.R05).
- **Re-invitation:** a new invitation for an email that has a pending one revokes the old invitation. The actor must be allowed to grant both the old invitation's role and the new one; otherwise 403 FORBIDDEN, and the old invitation is unchanged (extended CX-A.R05).
- `PATCH /users/{id}/role`.
- `POST /users/{id}/deactivate`, which removes the member's role in this organization (extended CX-A.R05).
- `POST /users/{id}/reactivate`, which restores a deactivated membership with the role it had (added 2026-12-15, closes PA-F-29). Rule 7 applies to that role.

Each route requires its own permission first (`users:invite` or `users:manage`). This table is then checked in the service layer.

| Granting role | ORG_OWNER | ORG_ADMIN | CREDIT_ANALYST | UNDERWRITER | SENIOR_UNDERWRITER | RISK_MANAGER | AUDITOR |
|---|---|---|---|---|---|---|---|
| ORG_OWNER | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| ORG_ADMIN | No | No | Yes | Yes | No | No | Yes |

No other system role may grant any role (they do not hold `users:invite` or `users:manage`).

**Rules:**
1. **Outside the table:** a grant of a role not marked Yes for the granter's role returns **403 FORBIDDEN** and writes nothing (no invitation, no role change).
2. **Why ORG_ADMIN cannot grant RISK_MANAGER:** RISK_MANAGER holds `policies:publish` and `models:approve`. Keeping it out of the administrator's reach separates policy and model authority from user administration, so an administrator cannot grant those powers to a second account they control.
3. **ORG_OWNER and ORG_ADMIN:** only an ORG_OWNER may grant either. This also means an ORG_ADMIN cannot create further administrators.
   - **SENIOR_UNDERWRITER (changed 2026-12-15, PA-F-24):** only an ORG_OWNER may grant it. SENIOR_UNDERWRITER is the checker role from SDE-2, so an ORG_ADMIN could otherwise give a maker and a checker role to two accounts it controls. This is the safest option of the open owner decision (DECISIONS-PENDING item 16); the owner may relax it.
4. **No self role change:** a user may not change their own role, whatever their role. The attempt returns **422 BUSINESS_RULE_VIOLATION** and changes nothing.
5. **Last owner:** demoting or deactivating the last active ORG_OWNER still returns 422 BUSINESS_RULE_VIOLATION (FR-ORG-05).
6. **Role version:** every accepted grant or role change bumps the membership's role_version (FR-IAM-11).
7. **Target's current role (added CX-A.R05, closes PA-F-22):** an actor may change the role of a member, or deactivate them, only if the actor's row in the table says Yes for that member's **current** role. For a role change, the actor's row must also say Yes for the **new** role.
   - **Consequence for ORG_ADMIN:** it cannot demote, re-role or deactivate an ORG_OWNER, an ORG_ADMIN or a RISK_MANAGER.
   - **ORG_OWNER:** can change or deactivate anyone, subject to the last-owner rule (FR-ORG-05) and the no-self-change rule.
   - **Failure:** 403 FORBIDDEN. Nothing is written and role_version is not bumped.
   - **Another tenant's member:** 404 NOT_FOUND, as for any foreign id.
8. **No self-deactivation (added CX-A.R05):** a user may not deactivate their own membership. The attempt returns 422 BUSINESS_RULE_VIOLATION, consistent with rule 4. Leaving an organization is an action another authorised member performs, which keeps the last-owner rule enforceable.
9. **Reactivation (added 2026-12-15, closes PA-F-29):** `POST /users/{id}/reactivate` (If-Match) sets a DEACTIVATED membership back to ACTIVE with its current role, bumps role_version and writes `user.reactivated`. No refresh token is restored; the member signs in again. An ACTIVE member returns 409 INVALID_STATE_TRANSITION.

### Check order for member changes

Added 2026-12-15, closes PA-F-26. Role change, deactivation and reactivation check, in this order, and stop at the first failure. Each refusal writes nothing.

1. **Permission:** the route's permission (`users:manage`), in the pipeline: 403 FORBIDDEN. Then, once no other member change of the organization is running, the caller's own membership is read again: 403 when it is no longer active, and the grant table uses the role it has now. Invitations do the same.
2. **Member exists in this organization:** otherwise 404 NOT_FOUND (another tenant's member included).
3. **Self:** the actor is the target: 422 BUSINESS_RULE_VIOLATION (rules 4 and 8). This runs before the grant table, so an ORG_ADMIN acting on itself gets 422, not 403.
4. **Grant table for the target's current role:** 403 FORBIDDEN (rule 7); for a role change, also for the new role.
5. **Version:** If-Match differs from the membership version: 409 VERSION_MISMATCH.
6. **State and last owner:** deactivating an inactive member or reactivating an active one: 409 INVALID_STATE_TRANSITION; removing the last active owner: 422 (rule 5).

Code: `apps/api/src/modules/identity/members.service.js` (`loadTarget`). Tests: `apps/api/tests/security/members.test.js` ("PA-F-26 check order") and `roles.test.js` (grant table).

**Custom roles are a separate rule.** The subset rule under "Custom roles" (SDE-2) applies only to custom roles. System-role grants follow this table only.

## Authority limits, maker-checker and overrides

These rules depend on the case, so they are checked **in the underwriting service**, not in middleware.

- **Maker approval limit (built, finish run task 3):**
  - **What it is:** an optional amount per loan product, `loan_products.maker_approval_limit_minor`. Above it a maker cannot approve or conditionally approve alone and must refer the case to a checker.
  - **When it applies:** the amount and the limit are copied to the case when it is queued and are fixed from then; a limit changed later does not change a queued case.
  - **No limit:** the earlier behaviour, a maker approves any amount alone; the product screen warns about it.
  - **Above the limit:** the decision returns `422 BUSINESS_RULE_VIOLATION`. The database refuses the same: CHECK `ck_underwriting_cases_approval_limit` and trigger `trg_underwriting_cases_limit`, which also needs a recorded CHECKER_APPROVE decision by the case's checker.
- **Authority limit (planned):** the maximum amount a role may approve, per tenant, in `role_authority_limits` (SDE-2). It is not built; until it is, the product limit above is the only amount rule.
- **Maker-checker (FR-UW-04):** an approval above the published policy's maker-checker threshold moves to PENDING_APPROVAL. The checker must:
  1. be a different user from every maker of the case, including one who referred it before it was reassigned. A violation returns `422 BUSINESS_RULE_VIOLATION`; the database also enforces it (CHECK constraints and trigger `trg_underwriting_decisions_checker_not_earlier_maker`);
  2. hold `underwriting:approve-as-checker` through SENIOR_UNDERWRITER (or a custom role with it), otherwise `403 FORBIDDEN`;
  3. have an authority limit covering the amount, otherwise `422 BUSINESS_RULE_VIOLATION`.
- **Overrides (FR-UW-05):**
  - **Definition:** a decision that differs from the recommendation.
  - **Justification:** mandatory, and it is stored only in Postgres, never in Kafka.
  - **Flagging:** the decision is flagged `is_override` and listed for review. Override and agreement rates are monitored (ADR-009).
- **Human decisions only:** no code path except the underwriting decision and checker actions sets a final status (FR-UW-07).

## Enforcement points

| Layer | What it enforces | Failure |
|---|---|---|
| Route middleware `authorize('<permission>')` | The route's catalogue permission, from the permission set cached under the current role_version | 403 FORBIDDEN |
| `tenantContext` | Active membership, organization not suspended, token rv current | 401 UNAUTHENTICATED, 403 FORBIDDEN, 401 TOKEN_EXPIRED |
| Service layer | Case-dependent rules: authority limits, maker-checker, claim ownership, state-machine guards, no role escalation | 403 FORBIDDEN, 409, 422 (per the state tables in [06 Domain model](06-domain-model.md)) |
| Repository and database | Tenant scoping and RLS: another tenant's id is simply not found | 404 NOT_FOUND |
| Web app | Hides buttons and menus the user cannot use (`allowedActions`, the permission list in the session) | **Display only, never enforcement.** Every action is re-checked by the API. |

**Required tests:**
- **Route-table test:** fails on any non-public route without `authorize()`.
- **Role negative tests:** for every role and every route, a role without the permission gets 403 (FR-IAM-07).

## PII unmasking

- **Masked by default:** API responses mask PAN (`XXXXXX234F`), phone (last 4 digits) and account numbers (last 4 digits).
- **Unmasked values:** returned only when the caller holds `pii:read` **and** sends `unmask=true` (NFR-SEC-04).
- **Audit:** every unmasked read writes a `pii.unmasked` audit event with user, entity and fields.
- **Default holder:** only ORG_OWNER holds `pii:read` by default. Others get it through a custom role.
- **Exports:** reports mask PII unless the requester holds `pii:read`, and every export is audited (FR-RPT-03).

## Platform administration

- **PLATFORM_ADMIN** (CredX staff) has **no tenant-data access** (FR-ORG-04). It manages tenant lifecycle through the platform catalogue only. Platform admins authenticate separately from tenant users, with mandatory MFA, and hold no memberships.
- **Break-glass access (Staff level, FR-ORG-06):**
  1. **Request:** a platform admin requests access to one organization, with a written reason and a duration of **at most 4 hours**.
  2. **Approval:** a **second, different** platform admin approves (`platform-break-glass:approve`). The requester cannot approve their own request.
  3. **Grant:** the grant is time-boxed (`break_glass_grants.starts_at`, `ends_at`). Access is read-only unless the request states otherwise and the approver accepts it.
  4. **Audit:** every request made under the grant is audited **in the tenant's own audit chain**.
  5. **Notification:** the tenant's ORG_OWNERs are notified when the grant starts, and they can see the grant and its audit trail.
  6. **Expiry:** access stops automatically at `ends_at`. There is no extension without a new request and approval.

## Related ADRs

- [ADR-0009](../adr/0009-humans-decide-models-recommend.md): Humans decide, models recommend
- [ADR-0011](../adr/0011-jwt-access-and-rotating-refresh-tokens.md): JWT access and rotating refresh tokens
