# Phase 3 security review

## Scope and results

The review covers the Express runtime, application services, account queries, JWT signing and verification, Argon2id adapter, and authorization at event and booking routes. Tests use isolated PostgreSQL with synthetic accounts. The Neon performance probe runs read-only against the separate staging target.

| Area | Review and evidence |
|---|---|
| Credentials | Tests verify salted Argon2id hashes, secure cost parameters, correct and incorrect password verification, case-insensitive unique registration and one winner in a concurrent first-registration race. Login returns the same response for unknown accounts and wrong passwords. |
| Tokens | Tests cover missing, malformed, expired, unsigned, altered and incorrectly signed tokens, issuer or audience constraints, and rejection of a caller-supplied role as an authority. Access tokens use a fixed algorithm, short expiry, and never appear in benchmark results. |
| Authorization | All event and booking routes require an authenticated actor. Tests cover administrator management operations, rejected customer privilege escalation, role demotion with a previously issued token, private history, and owner-only cancellation even for an administrator. |
| Input and SQL | Account queries bind input as parameters. Tests pass an email with a literal apostrophe and verify correct registration, exact login matching, and unchanged role. Validation rejects unexpected fields, including a supplied role. Existing catalog tests cover literal search punctuation. |
| Failure handling | Integration tests simulate unavailable authentication storage by renaming the account table inside an isolated database. Responses expose no internal error, credential or hash. Server logging retains only a diagnostic code. Existing transaction tests cover inventory rollback and connection release. |
| Throttling | The added regression demonstrated that five failed attempts against one normalized account did not trigger any account-specific protection before the fix. Failed logins are now limited by normalized account as well as the existing IP and process-wide quotas. |

## SOLID review

- **Single responsibility.** Request parsing and middleware handle transport policy, the authentication service coordinates account verification, and adapters own hashing, signing and persistence.
- **Open/closed.** Token and credential implementations can be substituted behind their small ports. Catalog and booking use cases remain unchanged when the identity mechanism changes.
- **Liskov substitution.** Account adapters must preserve uniqueness and distinguish absent rows from storage errors. Token adapters must reject invalid and expired subjects. PostgreSQL and JWT integration tests exercise these expectations.
- **Interface segregation.** Credential hashing, token signing and account storage have separate interfaces. Controllers do not receive SQL executors, and the catalog does not receive raw tokens.
- **Dependency inversion.** The composition root supplies PostgreSQL, Argon2id and JOSE to the application layer. Phase 2’s fixed-actor API exists only as a historical benchmark and regression fixture.

## Guidance and remaining risks

The Argon2id settings follow the documented 19 MiB, two-iteration, one-lane OWASP minimum. Throttling raises the cost of password guessing without lowering those settings. Per-process counters reset on restart, and a deliberate series of failures can temporarily block a real account. Public duplicate registration still reveals whether an email is taken. A future signup verification flow can change that response contract. TLS termination and proxy log redaction remain deployment requirements. [Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)

JWT verification pins the algorithm and validates issuer, audience, expiry and subject. The app reads the current actor from PostgreSQL so role changes take effect without waiting out a token. This phase has no individual token revocation mechanism. Parameterized SQL keeps literal values out of query structure. [REST Security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html) · [SQL Injection Prevention](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)

The JWT key regression initially failed to load because of a duplicate import. I corrected the test, reran it against the baseline to reproduce token verification failure after key-buffer mutation, and then verified the imported-key implementation passed. The commits retain that sequence.

## Review checkpoint

The fail-closed factory regression verifies that the runtime app rejects missing security dependencies. The separate historical benchmark fixture does not participate in runtime composition. The [test](PHASE3-TEST-REPORT.md), [coverage](PHASE3-COVERAGE.md), and [staging](../../STAGING.md) reports record release verification.
