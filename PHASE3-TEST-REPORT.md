# Phase 3 release test execution

Node.js 24.16.0, Windows and Docker PostgreSQL 18.3.

Tested source commit 2454322. TypeScript and Prisma schema checks passed.

All 75 tests passed with zero skips. Coverage includes Phase 1 and Phase 2 regressions, authentication, route permissions, booking ownership, rate limits, failures, restart persistence, and fail-closed application wiring. Both Prisma migrations applied to an empty Compose database. A repeated deploy found no pending migrations.

    node --test --experimental-test-coverage --test-concurrency=4

```text
✔ books one or multiple tickets and records the purchase (3.3504ms)
✔ rejects invalid quantities and insufficient seats without changing inventory (0.8148ms)
✔ rejects bookings for past events and at the start instant (0.292ms)
✔ rejects totals outside the safe integer range without deducting seats (0.242ms)
✔ lists only the acting user’s purchases and preserves the booked total (0.5036ms)
✔ cancels a booking, restores inventory, and keeps the original purchase in history (0.4798ms)
✔ rejects duplicate cancellations without restoring seats again (0.2616ms)
✔ rejects cancellation at or after event start without changing the purchase or seats (0.3224ms)
✔ rejects cancellation by another user and an unknown booking without changing stored state (0.3253ms)
✔ rejects cancellation when restoring seats would exceed the safe integer range (0.2547ms)
✔ the composition root shares inventory and injects clock, identity, and IDs (3.3619ms)
✔ composition rejects an empty user with a stable error code (0.251ms)
✔ repeated injected IDs cannot overwrite existing events or purchases (0.3462ms)
✔ create assigns distinct IDs and rejects duplicate codes (4.5177ms)
✔ reject invalid details (0.4534ms)
✔ edit details atomically and preserve identity (0.4275ms)
✔ delete releases code and rejects missing events (0.2927ms)
✔ seat additions require positive whole numbers (0.3742ms)
✔ upcoming excludes the start instant and includes sold-out events (0.3036ms)
✔ combine text, category, inclusive date and price filters (0.5708ms)
✔ memory satisfies the shared repository contract (3.9001ms)
✔ confirmed bookings block event deletion and cancelled history survives deletion (6.5429ms)
✔ available seats plus confirmed tickets tracks capacity through mixed operations (1.2371ms)
✔ rejects seat additions that would prevent a future cancellation (0.3855ms)
✔ search defaults to upcoming events and supports one-sided bounds (0.5223ms)
✔ rejects non-text event details and a fractional timestamp before saving (0.5058ms)
✔ changing event codes releases the old code and keeps the new code reserved through bookings (0.5855ms)
✔ operator provisioning creates a new admin and refuses to promote a registered user (3892.489ms)
✔ catalog and booking use cases preserve capacity when mutations overlap (2842.6201ms)
✔ a failure after the booking status write rolls back both changes (2785.6817ms)
✔ credential hashing uses independent salts and verifies only the matching password (141.2422ms)
✔ concurrent first registrations produce one account and preserve bound query values (3150.3129ms)
✔ malformed tokens and unauthenticated requests cannot enter any protected route (2783.1755ms)
API operation failed 42P01
API operation failed 42P01
✔ database failures in registration and login never disclose credentials or internals (3085.4075ms)
✔ failed logins are limited by normalized account before the IP quota (3306.133ms)
✔ registration hashes the password and assigns USER; email is unique regardless of case (3132.2606ms)
✔ login issues a bearer token and treats missing accounts and bad passwords alike (3084.6192ms)
✔ roles protect catalog mutations and verified identity scopes booking ownership (3744.7374ms)
✔ JWT verification rejects expired, mismatched and unsigned tokens (2990.0836ms)
✔ booking endpoints enforce actor ownership and preserve price and history (3296.8896ms)
✔ booking rejects started events and unexpected database errors remain private (2880.5463ms)
✔ a blocked purchase times out, rolls back and releases its pooled connection (3338.2362ms)
✔ statement timeout rolls back the deduction and the pool remains usable (3416.526ms)
✔ idle transaction termination rolls back and discards the dead connection (3220.3336ms)
✔ event REST lifecycle preserves catalog, filters and seat inventory (3122.4051ms)
✔ REST rejects malformed input, unsupported media and oversize requests consistently (3230.1019ms)
✔ catalog, filtered search and booking history are bounded and page in stable order (3198.8345ms)
✔ inventory and booking history persist through two fresh API processes (6250.3092ms)
✔ invalid inventory requests and empty searches never mutate persisted events (3105.2118ms)
✔ a database connection refusal produces a sanitized 503 (27.2218ms)
✔ PostgreSQL satisfies the shared repository contract (3335.4122ms)
✔ a failed booking insert rolls back the seat change and confirmed bookings block deletion (2944.0113ms)
✔ a stale purchase cannot overwrite inventory committed by another writer (2819.5616ms)
✔ migrations are repeatable and enforce PostgreSQL integrity (6172.1405ms)
✔ security headers, exact CORS allowlist and rate limits protect auth routes (3293.6437ms)
✔ books atomically and preserves the historical price after an event edit (2797.568ms)
✔ invalid, insufficient and started purchases leave the database unchanged (2437.6181ms)
✔ a booking foreign-key violation rolls back an inventory deduction (2458.878ms)
✔ a database exception after deduction rolls back both booking writes (2412.0098ms)
✔ only the owner can cancel once before the event starts (2290.2404ms)
✔ a database exception after restoration rolls back both cancellation writes (2351.6747ms)
✔ a colliding booking primary key rolls back the second deduction (2392.3258ms)
✔ PG_TEST_ADMIN_URL rejects hosted endpoints, redirects, and production mode (3.5232ms)
✔ PG_BENCH_ADMIN_URL rejects hosted endpoints, redirects, and production mode (0.678ms)
✔ event validation normalizes the code without changing the input (1.5605ms)
✔ booking policy calculates totals and restores seats without mutating snapshots (1.4341ms)
✔ domain rejects overflow, invalid quantities and the exact start boundary (1.0406ms)
✔ API config requires a canonical JWT key and validates ports and origins (3.3549ms)
✔ shutdown drains a pending response and closes database resources exactly once (3079.6704ms)
✔ the runtime HTTP factory rejects missing authentication wiring (1.8716ms)
✔ the JWT adapter keeps the configured key stable when the input buffer changes (17.5535ms)
✔ pool config requires a PostgreSQL URL and a positive bounded pool size (2.7891ms)
✔ transaction pooler mode omits direct-session startup settings (0.3461ms)
✔ a failed rollback discards the client and preserves the original error (5.8427ms)
✔ staging guard requires separate and internally consistent Neon endpoints (5.4538ms)
ℹ tests 75
ℹ suites 0
ℹ pass 75
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 41631.9469
```
