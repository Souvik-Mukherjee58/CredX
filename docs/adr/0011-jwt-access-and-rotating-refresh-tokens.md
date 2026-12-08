# ADR-0011: JWT access tokens and rotating refresh tokens

## Status

Accepted

## Date

2026-12-08

## Context

The SPA needs authenticated API calls without exposing long-lived credentials to scripts, while the API must stay stateless per request and allow quick revocation (blueprint section 10).

## Decision

- **Access token:**
  - A 15-minute JWT (HS256 at SDE-1; RS256 with `kid` rotation at Staff).
  - Claims: `sub`, `org`, `rv` and `jti`.
  - Held in memory only.
- **Refresh token:**
  - A 256-bit random value in an `httpOnly; Secure; SameSite=Strict` cookie on `/api/v1/auth`.
  - Stored as SHA-256, and rotated on every use.
  - Reusing a rotated token revokes the whole family.
  - Lifetime: 7 days sliding, 30 days absolute.
- **CSRF:** the refresh and logout routes also require an `X-CSRF` header.
- **Stale role version:** an older `rv` than the membership's role_version returns 401 TOKEN_EXPIRED, so role changes apply on the next request.

## Alternatives considered

- **Server-side sessions only:** a database or Redis lookup on every request.
- **Long-lived JWTs in localStorage:** exposed to script injection and hard to revoke.
- **An external identity provider:** outside the stack.

## Advantages

- **Short exposure window:** short-lived bearer tokens.
- **Theft detection:** refresh theft is detected by reuse.
- **No CSRF on bearer routes.**

## Disadvantages

- **Revocation lag:** a revoked session's access token stays valid until it expires, at most 15 minutes.

## Risks

- **Script injection:** can still act within a live session. Mitigated by the CSP.
- **Signing key leakage:** mitigated by Secrets and rotation.

## Consequences

- **Flows and token table:** in [Authentication](../architecture/authentication.md).
- **Storage:** the refresh_tokens table in [07 Database architecture](../architecture/07-database-architecture.md).
- **Threats:** T-02 and T-03 in the [threat model](../security/threat-model.md).

## Related requirements

FR-IAM-02, FR-IAM-03, FR-IAM-06, FR-IAM-11, NFR-SEC-03, NFR-SEC-06.

## Related open decisions

OD-11 (MFA roles), OD-13 (users in several organizations), OD-15 (invitation delivery).
