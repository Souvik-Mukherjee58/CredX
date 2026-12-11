# ADR-0013: bcrypt password hashing instead of argon2id

## Status

Proposed (taken by the autopilot run of 2026-12-11; needs owner acceptance, see DECISIONS-PENDING item 1). Supersedes the hashing part of [ADR-0011](0011-jwt-access-and-rotating-refresh-tokens.md).

## Date

2026-12-11

## Context

NFR-SEC-03, ADR-0011 and the dependency register name argon2id through the `argon2` package. The run's pre-approved package list names `bcrypt` and not `argon2`, and forbids packages outside the list. Node 22 has no built-in argon2. bcrypt reads at most 72 bytes of input, while the password policy allows 128 characters.

## Decision

Hash passwords with bcrypt (cost 12 in production, `PASSWORD_HASH_COST`), after reducing the password to base64(SHA-256(password)): 44 ASCII bytes with no NUL, so every character of a 128-character password counts. The rehash-on-login rule applies to the bcrypt cost. The database check is `ck_users_password_hash_bcrypt`.

Code: `apps/api/src/platform/passwords.js`. Tests: `apps/api/tests/integration/auth.test.js` ("NFR-SEC-03 stores only a bcrypt hash"), `apps/api/tests/unit/platform.test.js` (policy).

## Alternatives considered

- argon2id with the `argon2` package: preferred by the documents, but outside the approved list for this run.
- Node built-in scrypt: no package, memory-hard, but matches neither the documents nor the approved list.

## Advantages

Widely reviewed algorithm with prebuilt binaries; no unapproved dependency; full-length passwords are significant.

## Disadvantages

bcrypt is not memory-hard, so GPU guessing is cheaper than against argon2id. The pre-hash is a CredX-specific construction.

## Risks

A future switch to argon2id needs a dual-verify period. Detection: the hash prefix in `users.password_hash` shows the algorithm of every row.

## Consequences

If the owner prefers argon2id: approve the `argon2` package, add a migration widening the hash check, verify either format at login and rehash to argon2id on success.

## Related requirements

NFR-SEC-03, FR-IAM-02, FR-IAM-04

## Related open decisions

OD-17
