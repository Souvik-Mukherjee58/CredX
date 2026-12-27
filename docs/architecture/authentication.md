# Authentication

This document specifies how users prove who they are: registration, login, tokens, refresh, logout, invitations, password reset, lockout and MFA.

- **Part of:** the [security architecture](11-security-architecture.md). Derived from blueprint section 10 of the [Phase A blueprint](../blueprint/CredX-Phase-A-Blueprint.md).
- **Related documents:** [Authorization](authorization.md), [Multi-tenancy](multi-tenancy.md), [Threat model](../security/threat-model.md), [07 Database architecture](07-database-architecture.md), [08 API architecture](08-api-architecture.md).
- **Requirements:** FR-IAM-01 to FR-IAM-06, FR-IAM-09 to FR-IAM-11, NFR-SEC-03, NFR-SEC-06, NFR-SEC-09.
- **Excluded:** no external identity provider (blueprint constraint). SSO is aspirational.

## Rules for every authentication response

1. **No account enumeration.** Unknown email, wrong password, locked account and deactivated membership all return the same `401 UNAUTHENTICATED` with the same message and similar timing. To keep timing similar, an argon2id verification also runs against a fixed dummy hash when the email is unknown. Password reset always returns `202`.
   - **Registration exception:** registration returns `409 DUPLICATE` for a taken email. This residual enumeration risk is accepted, rate-limited and recorded as T-24 in the threat model.
   - **Invitation exception at SDE-1 (CX-A.R06):** the inviting admin holds the acceptance link at SDE-1 (OD-15), so they can tell from acceptance outcomes whether the invited email already has a CredX account. This is also accepted and recorded under T-24. It closes at SDE-2, when the link is emailed only to the invitee.
2. **No secrets in URLs.** Invitation and reset tokens travel in request bodies, never in paths or query strings, so they never reach ingress or access logs.
3. **Generic errors.** Error bodies never contain stack traces, SQL or PII (NFR-SEC-09).

## Flows

### Registration (FR-IAM-01)

```mermaid
sequenceDiagram
    actor U as New lender admin
    participant W as Web app
    participant A as API
    participant DB as PostgreSQL
    U->>W: Organization name, slug, owner name, email, password
    W->>A: POST /auth/register-organization
    A->>A: Rate limit (10 per minute per IP), Zod validation, password policy
    A->>A: argon2id hash, generate tenant data key and wrap it with the master key
    A->>DB: One transaction - organization (dek_wrapped), user, ORG_OWNER membership, audit chain head, audit event
    A->>DB: Insert refresh token row (SHA-256 of token, new family)
    A-->>W: 201 with access token in body, refresh token in httpOnly cookie
    W->>W: Keep access token in memory only
```

The diagram shows registration creating the tenant, its encryption key and the first owner in one transaction, then starting a session.

### Login (FR-IAM-02, FR-IAM-04)

```mermaid
sequenceDiagram
    actor U as User
    participant W as Web app
    participant A as API
    participant DB as PostgreSQL
    U->>W: Email, password, optional organization slug
    W->>A: POST /auth/login
    A->>DB: Load user by email (or none)
    A->>A: Verify argon2id (dummy hash if no user)
    alt Wrong password, unknown email, or locked
        A->>DB: Count failure, maybe set locked_until, audit event
        A-->>W: 401 UNAUTHENTICATED (same message)
    else Correct and not locked
        A->>A: Rehash if stored argon2id parameters are below current
        A->>DB: Pick membership (slug required if more than one, OD-13), reset failure count
        A->>DB: Insert refresh token (new family), audit user.login_succeeded
        A-->>W: 200 access token, refresh cookie (or mfaRequired from SDE-2)
    end
```

The diagram shows a successful login and the single indistinguishable failure response for wrong password, unknown email and lockout.

### Refresh (FR-IAM-02, FR-IAM-03)

```mermaid
sequenceDiagram
    participant W as Web app
    participant A as API
    participant DB as PostgreSQL
    W->>A: POST /auth/refresh with refresh cookie and X-CSRF header
    A->>DB: Find token by SHA-256 hash
    alt Token unknown, expired or revoked
        A-->>W: 401 UNAUTHENTICATED
    else Token already rotated (replaced_by set)
        A->>DB: Revoke whole family (REUSE_DETECTED), audit refresh_token.reuse_detected
        A-->>W: 401 UNAUTHENTICATED
    else Valid
        A->>DB: Check membership active and organization not suspended
        A->>DB: Insert new token in same family, set replaced_by on old token
        A-->>W: 200 new access token (current role_version as rv), new refresh cookie
    end
```

The diagram shows token rotation on every refresh and family-wide revocation when a rotated token is presented again.

### Logout and logout-all (FR-IAM-06)

```mermaid
sequenceDiagram
    participant W as Web app
    participant A as API
    participant DB as PostgreSQL
    W->>A: POST /auth/logout (bearer, refresh cookie, X-CSRF)
    A->>DB: Revoke this session's refresh tokens (LOGOUT), audit user.logged_out
    A-->>W: 204, cookie cleared
    W->>A: POST /auth/logout-all (bearer)
    A->>DB: Revoke every active refresh token of the user (LOGOUT_ALL), audit user.logged_out_all
    A-->>W: 204
```

The diagram shows single-session and all-session logout. Access tokens already issued stop on their next request (see "Ended sessions"). Logout ends the session its access token names, and also the session of the refresh cookie when that is another one of the same user, because the cookie is cleared.

### Password change (FR-IAM-06, NFR-SEC-03)

`POST /auth/password` (bearer, refresh cookie, X-CSRF) takes the current and the new password.

- **Check:** the current password goes through the login lockout. A wrong password and a locked account give the same 422, with the path `currentPassword`; it is not a 401, because the session is valid. A failure is audited as `user.password_change_failed`.
- **Policy:** the same as at registration, and the new password must differ from the current one.
- **Effect, in one transaction:** the new hash is stored, the lockout is cleared, every other session of the user in every organization is revoked (`PASSWORD_CHANGED`), and `user.password_changed` is audited. The session named by the access token of the request goes on.
- **Races:** the change takes the user's session lock, so a refresh finishes before it, and is then revoked, or waits and gets 401. A login that checked the old password checks it again under the user's row lock before it starts a session. Of two changes at once, one succeeds.
- **Access tokens** of the other sessions get 401 on their next request (see "Ended sessions").
- **Forgotten password:** see "Password reset" below. A password change also ends an open reset link of the user.

### Invitation acceptance (FR-IAM-05)

```mermaid
sequenceDiagram
    actor N as Invitee
    participant W as Web app
    participant A as API
    participant DB as PostgreSQL
    N->>W: Open invitation link (token in URL fragment, never sent to servers)
    W->>A: POST /auth/invitations/accept with token, password (and full name if new) in body
    A->>DB: Find invitation by SHA-256 of token
    alt Unknown, accepted, revoked or older than 72 hours
        A-->>W: 404 NOT_FOUND
    else Valid token
        A->>DB: Look up the invitation email in users
        alt No user with that email (new user)
            A->>A: Require fullName and password, apply password policy, argon2id hash
            A->>DB: One transaction - new user, membership, accepted_at, audit invitation.accepted (userType NEW)
            A-->>W: 201 session
        else Existing user, locked or wrong password
            A->>DB: Count the failure toward lockout, audit user.login_failed; invitation stays unused
            A-->>W: 401 UNAUTHENTICATED (same as login)
        else Existing user, membership already exists in this organization
            A-->>W: 409 CONFLICT, nothing changes
        else Existing user, correct password
            A->>DB: One transaction - membership, accepted_at, audit invitation.accepted (userType EXISTING); password hash untouched
            A-->>W: 201 session
        end
    end
```

The diagram shows a single-use invitation being redeemed by a new user or by an existing CredX user. The token travels in the URL fragment and the request body only, so it never appears in server logs.

**Acceptance rules (added CX-A.R01, closes PA-F-01):**

| Case | Condition | Behaviour | Response |
|---|---|---|---|
| Invalid token | Unknown, already accepted, revoked, older than 72 hours, or its inviter is no longer an active member who may grant the role | Nothing changes | 404 NOT_FOUND |
| New user | No user exists with the invitation email | `fullName` and `password` are required; the password policy applies (400 VALIDATION_FAILED otherwise); a user and a membership with the invited role are created in one transaction | 201 with a session |
| Existing user, correct password | A user exists with the invitation email, is not locked, and the submitted password verifies against the stored argon2id hash | The membership is created in one transaction. **The password hash is never written or changed on this path**, and `fullName` is ignored. | 201 with a session |
| Existing user, wrong password | Verification fails | The failure counts toward the FR-IAM-04 lockout and writes `user.login_failed`; the invitation stays unused and can be retried | 401 UNAUTHENTICATED, identical to a failed login |
| Existing user, locked | `locked_until` is in the future | No verification result is revealed; the invitation stays unused | 401 UNAUTHENTICATED, identical to a failed login |
| Membership already exists | The user already has a membership (active or deactivated) in this organization | Nothing changes; the invitation stays unused. A deactivated member is restored with `POST /users/{id}/reactivate` (authorization.md rule 9), not by an invitation. | 409 CONFLICT |

**An invitation ends with its inviter's right to give it.** Deactivating a member, or changing their role, revokes their
unused invitations for the roles they may no longer grant, in the same transaction (audit `invitation.revoked`); a later
reactivation does not bring them back. Acceptance checks the inviter too. Both lock the inviter's membership first, so
an acceptance at the same moment either finishes first and stands, or is refused.

**Why the existing-user path never writes a password:**
- **Threat:** organization registration is public, and at SDE-1 the inviting admin receives the acceptance link (OD-15). If acceptance could set a password, any self-registered tenant admin could invite another tenant's user and take over that account.
- **Rule:** the existing user must prove they own the account with its current password. A user who forgot it uses password reset (FR-IAM-10) first.

**What the outcome reveals (corrected CX-A.R06, PA-F-23):**
- **To someone without a token:** nothing. An unknown token is always 404.
- **To the token holder, including a wrong password:** a wrong password for an existing account returns the same 401 as any failed login. The 409 CONFLICT for an existing membership is returned only after the password has been verified.
- **To the token holder at SDE-1:** the holder **can** tell whether the invited email has an account. A new email succeeds with any valid fullName and password, or gets 400 if fullName is missing, while an existing account gets 401 without its current password. Validating the request shape differently (option (a) in CX-A.R06) cannot remove this signal, because the success path itself differs. CX-A.R06 therefore chose option (b): state the signal and accept it under T-24.
- **Who holds the token at SDE-1:** only the inviting admin, who already knows the email. The signal closes at SDE-2, when the link is emailed only to the invitee (OD-15).

**Email ownership (CX-A.R06, recorded under T-37):**
- **SDE-1 gap:** nothing proves that the invitee owns the invited email. Likewise, registration does not prove the registrant owns theirs. An inviter or a registrant can therefore create a global CredX account for an email they do not own.
- **Residual risk:** the real owner later finds an account they did not create, and must use password reset to take it over.
- **What closes it at SDE-2:** email delivery of invitation links and password reset (FR-IAM-10, OD-15). No email provider or dependency is added at SDE-1.

**MFA at acceptance (SDE-2, FR-IAM-09, OD-11):**
- **Who (corrected 2026-12-15, PA-F-28):** any accepting user, new or existing, who is MFA-enrolled, who holds an MFA-mandatory role in any organization, or whose **invited role** is MFA-mandatory. A new user invited to an MFA-mandatory role must enrol before the membership exists.
- **Response:** after the correct password, acceptance returns `202 { mfaRequired: true, mfaToken }` instead of a session (for a new user, `mfaEnrollmentRequired: true`). `mfa_challenges` records `invitation_id`, so the challenge can complete only that invitation.
- **When the membership is created:** only after `POST /auth/mfa/challenge` succeeds, together with `accepted_at`.
- **If the challenge fails:** the invitation stays unused.

**Audit:** `invitation.accepted` records `userType` (NEW or EXISTING), the user id and the membership id. It contains no other PII.

**Invitation delivery before SDE-2:**
- **No email provider yet:** there is no approved email provider before SDE-2 (see OD-15).
- **SDE-1 behaviour:** the invitation link is returned once in the `POST /auth/invitations` response, so the inviting admin can share it through the lender's own channel. It is never logged or stored in plain text.

### Password reset (FR-IAM-10)

There is no email service, so CredX cannot send a link by itself, and the web app says so. An operator checks who is asking and creates the link with a script ([runbook](../operations/runbooks.md#a-user-forgot-the-password)).

```mermaid
sequenceDiagram
    actor U as User
    actor O as Operator
    participant W as Web app
    participant A as API
    participant DB as PostgreSQL
    U->>O: Asks for help through the lender
    O->>U: Calls back on a known number, checks who it is
    O->>DB: scripts/password-reset-link.js (owner role), with name and reason
    DB-->>O: Hash stored, earlier link revoked, audited; the link is printed once
    O->>U: The link, through the checked channel
    U->>W: Opens the link (token in the fragment, removed from the address bar)
    W->>A: POST /auth/password-reset/confirm with token and new password
    alt Unknown, used, replaced or expired link, or a user who can no longer log in
        A-->>W: 404 NOT_FOUND, always the same answer
    else Working link
        A->>DB: One transaction - new hash, link used, every session ended (PASSWORD_RESET), lockout cleared, audit
        A-->>W: 204, no session
    end
```

The diagram shows a reset from the call for help to the new password.

- **Who may create a link:** whoever holds the owner role's credentials (`MIGRATION_DATABASE_URL`). There is no route, and the API's database role has no INSERT on `password_reset_tokens`. An organization's admin cannot do it, because the user may belong to other organizations.
- **Token:** 256-bit, single use, 30 minutes, stored as a SHA-256 hash. Creating a link or changing the password ends the user's open one.
- **Policy:** the same as at registration. A refused password does not spend the link, and that answer does not depend on the link.
- **Races:** the reset takes the locks of a password change in the same order. Of two uses one succeeds. A login or a change that checked the old password first is ended or refused.
- **Audit:** `user.password_reset_link_created` and `user.password_reset`. The platform chain holds the operator's name and the reason. The chains of the user's organizations hold the event without them, because a reason may name another organization.

## Password hashing and policy (NFR-SEC-03)

- **Algorithm:** argon2id via the approved `argon2` package, with memory 19 MiB (19456 KiB), iterations 2 and parallelism 1 (OWASP guidance in the blueprint).
- **Encoding:** the parameters are part of the stored encoded hash (`$argon2id$v=19$m=19456,t=2,p=1$...`).
- **Rehash on login:** after a successful verification, if the stored parameters are weaker than the current configuration, the password is rehashed and saved in the same transaction. Parameter upgrades therefore roll out without forcing resets.
- **Cost target:** under 100 ms per hash on an API pod (2 vCPU). This is a **target**, measured at SDE-3, and it is the reason for the auth rate limits.
- **Policy:**
  - at least 12 characters, and at most 128;
  - checked against a bundled list of the most common breached passwords (the blueprint's top-100k list; no external call);
  - **no composition rules** (no forced symbols or digits);
  - the password must not equal the email.
  - The breached list is a data file in the repository; its source and licence are confirmed in CX-1.06.

## Tokens

| Token | Format | Lifetime | Storage | Rules |
|---|---|---|---|---|
| Access token | JWT, HS256 at SDE-1; RS256 with `kid` and key rotation at Staff | 15 minutes | Client memory only, never localStorage or sessionStorage | Claims: `sub` (user id), `org` (organization id), `sid` (session: the refresh-token family), `rv` (membership role_version), `jti`, `iat`, `exp`. Signing key from a Kubernetes Secret (environment variable in development). |
| Refresh token | 256-bit random value, base64url | 7 days sliding, 30 days absolute (family_expires_at) | Cookie `credx_refresh` (draft name): `httpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`. Server side: SHA-256 hash only (refresh_tokens.token_hash). | Rotated on every use; presenting a rotated token revokes the whole family (FR-IAM-03). |
| MFA challenge token (SDE-2) | 256-bit random | 5 minutes, single use | SHA-256 hash, server side | Issued after a correct password when MFA is required; exchanged with a TOTP code for a session. |
| Invitation token | 256-bit random | 72 hours, single use | SHA-256 hash (invitations.token_hash) | Bound to the invited email and role. |
| Password reset token | 256-bit random | 30 minutes, single use | SHA-256 hash (password_reset_tokens) | Created by an operator's script only. An older unused token is revoked when a new one is issued or the password changes. |

**SPA token handling:**
- **On load:** the web app keeps the access token in a JavaScript module variable. On page load it calls `POST /auth/refresh`, a silent refresh using the cookie, to get a new access token.
- **During use:** it refreshes about 60 seconds before expiry, or on a `401 TOKEN_EXPIRED`.
- **Never persisted:** it never writes tokens to localStorage, sessionStorage or IndexedDB (NFR-SEC-06).

## CSRF

- **Cookie routes:** only `/auth/refresh`, `/auth/logout` and `/auth/password` use the refresh cookie. They require both the `SameSite=Strict` cookie and an `X-CSRF` header. Browsers do not add custom headers to cross-site requests, and preflight is rejected by the CORS allow-list. A missing header returns `403 FORBIDDEN`.
- **Bearer routes:** all other routes use `Authorization: Bearer`, which browsers never attach automatically, so they are not exposed to CSRF.

## Lockout and auth rate limits (FR-IAM-04)

- **Lockout:**
  - **Trigger:** 5 failed logins or password changes within 15 minutes (window starts at `first_failed_login_at`) set `locked_until = now + 15 minutes`.
  - **While locked:** every login returns the same 401.
  - **Unlocking:** the lock clears when it expires, or on password reset.
  - **Audit:** every attempt, failure and lock is audited (`user.login_failed`, `user.locked`).
- **Rate limits:**
  - Auth routes (register-organization, login, refresh, invitations/accept, password-reset/confirm): 10 requests per minute per IP.
  - Password change: 10 requests per minute per user.
  - Exceeding a limit returns 429 with Retry-After.
- **Lockout as denial of service:** because lockout can be abused to lock out a victim, the limit is per account and short (15 minutes). MFA at SDE-2 reduces the value of guessing.

## MFA (FR-IAM-09, SDE-2)

- **Method:** TOTP (RFC 6238), 6 digits, 30-second step, ±1 step tolerance, with each code usable once.
  - **Library:** implemented with Node's built-in `crypto` HMAC (no new package). A TOTP library would need an open decision.
- **Enrolment:**
  1. `POST /auth/mfa/enroll` (session) returns a secret and an otpauth URI for the user's authenticator app.
  2. `POST /auth/mfa/verify` confirms enrolment with a first code.
  3. The secret is stored AES-256-GCM encrypted in `user_mfa_factors.secret_enc`.
- **Recovery codes:** 10 one-time codes shown once at enrolment, stored as argon2id hashes in `user_mfa_recovery_codes`. Using one is audited, and regeneration invalidates the old set.
- **Mandatory roles:** ORG_ADMIN and SENIOR_UNDERWRITER (FR-IAM-09). The recommendation under OD-11 adds ORG_OWNER and RISK_MANAGER. A user holding a mandatory role who has not enrolled is forced through enrolment at login.
- **Login with MFA:**
  1. A correct password returns `200 { mfaRequired: true, mfaToken }` and no session.
  2. `POST /auth/mfa/challenge` with mfaToken and a TOTP or recovery code returns the session.
  3. Five wrong codes for one mfaToken invalidate it (target).

## Ended sessions

- **What a session is:** one family of refresh tokens. Every access token names it in `sid`.
- **How it ends:** password change (all but the one in use), logout, logout-all, reuse of a refresh token, deactivation of the membership, suspension of the organization, or 30 days.
- **Effect:** `credx_live_session` checks it inside the one access read of every request, and the answer is never cached. The next request of an ended session gets `401 TOKEN_EXPIRED`. A request that passed the check before the session ended is finished; there is no other outcome.
- **Client:** on `TOKEN_EXPIRED` the web app refreshes once. An ended session is refused there too (401), and the web app shows the login page and keeps the return path for the same person.
- **Rollout:** a token issued before `sid` existed counts as expired, so the client refreshes silently. API processes of the earlier release ignore the claim and accept the new tokens for their usual 15 minutes, so **sessions end at once only when the last old process is gone**. While both run, a refresh answered by an old process gives a token that a new one refuses: that page shows an error with "Retry", and nobody is logged out.

## Role version (rv) (FR-IAM-11)

- **Bumping:** any change to a membership's role, or to the permissions of that role, increments `memberships.role_version` in the same transaction.
  - The prompt's `users.role_version` is realised per membership, because a user can belong to several organizations (OD-13).
- **Checking:** `tenantContext` compares the token's `rv` with the membership's current `role_version`.
  - **Lower:** `401 TOKEN_EXPIRED`. The client silently refreshes, and the refreshed token carries the new rv and new permissions.
  - **Effect:** a downgrade takes effect on the next request, and no request is served with stale permissions.
- **No cache:** membership, role version and permissions are read on every request in one round trip (`credx_live_session`), so a role change or deactivation applies to the next request.

## Performance notes (to be measured at SDE-3)

- **argon2id:** target under 100 ms per hash per login. Rate limits cap the CPU an attacker can consume.
- **Rate limits:** cost one Redis round trip per request.
- **Session, membership and permission lookup:** one database round trip per request, not cached.

None of these costs is measured yet; NFR-PERF-01 measurement at SDE-3 includes them.

## Related ADRs

- [ADR-0011](../adr/0011-jwt-access-and-rotating-refresh-tokens.md): JWT access and rotating refresh tokens
