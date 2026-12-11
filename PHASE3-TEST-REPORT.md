# Phase 3 execution report

Node.js 24.16.0, Windows and isolated native PostgreSQL 18.3.

Tested source commit e41d107. TypeScript checking passed.

Run with a dedicated PG_TEST_ADMIN_URL set.

    node --test --experimental-test-coverage --test-concurrency=4

```text
✔ books one or multiple tickets and records the purchase (3.7558ms)
✔ rejects invalid quantities and insufficient seats without changing inventory (0.8947ms)
✔ rejects bookings for past events and at the start instant (0.3167ms)
✔ rejects totals outside the safe integer range without deducting seats (0.2478ms)
✔ lists only the acting user’s purchases and preserves the booked total (0.5633ms)
✔ cancels a booking, restores inventory, and keeps the original purchase in history (0.5199ms)
✔ rejects duplicate cancellations without restoring seats again (0.2829ms)
✔ rejects cancellation at or after event start without changing the purchase or seats (0.3701ms)
✔ rejects cancellation by another user and an unknown booking without changing stored state (0.3536ms)
✔ rejects cancellation when restoring seats would exceed the safe integer range (0.2583ms)
✔ the composition root shares inventory and injects clock, identity, and IDs (3.6997ms)
✔ composition rejects an empty user with a stable error code (0.2453ms)
✔ repeated injected IDs cannot overwrite existing events or purchases (0.3813ms)
✔ create assigns distinct IDs and rejects duplicate codes (3.976ms)
✔ reject invalid details (0.4933ms)
✔ edit details atomically and preserve identity (0.5625ms)
✔ delete releases code and rejects missing events (1.1718ms)
✔ seat additions require positive whole numbers (0.6519ms)
✔ upcoming excludes the start instant and includes sold-out events (0.4878ms)
✔ combine text, category, inclusive date and price filters (0.594ms)
✔ memory satisfies the shared repository contract (4.4458ms)
✔ confirmed bookings block event deletion and cancelled history survives deletion (8.1365ms)
✔ available seats plus confirmed tickets tracks capacity through mixed operations (1.3741ms)
✔ rejects seat additions that would prevent a future cancellation (0.542ms)
✔ search defaults to upcoming events and supports one-sided bounds (0.5832ms)
✔ rejects non-text event details and a fractional timestamp before saving (0.5578ms)
✔ changing event codes releases the old code and keeps the new code reserved through bookings (0.6031ms)
✔ operator provisioning creates a new admin and refuses to promote a registered user (6779.1157ms)
✔ catalog and booking use cases preserve capacity when mutations overlap (5344.0696ms)
✔ a failure after the booking status write rolls back both changes (5830.1134ms)
✔ credential hashing uses independent salts and verifies only the matching password (168.5054ms)
✔ concurrent first registrations produce one account and preserve bound query values (6503.2841ms)
✔ malformed tokens and unauthenticated requests cannot enter any protected route (5655.6261ms)
API operation failed 42P01
API operation failed 42P01
✔ database failures in registration and login never disclose credentials or internals (8234.4285ms)
✔ failed logins are limited by normalized account before the IP quota (5247.0596ms)
✔ registration hashes the password and assigns USER; email is unique regardless of case (6579.4006ms)
✔ login issues a bearer token and treats missing accounts and bad passwords alike (6770.0145ms)
✔ roles protect catalog mutations and verified identity scopes booking ownership (6988.1557ms)
✔ JWT verification rejects expired, mismatched and unsigned tokens (5942.2541ms)
✔ booking endpoints enforce actor ownership and preserve price and history (7557.9232ms)
✔ booking rejects started events and unexpected database errors remain private (5780.9754ms)
✔ a blocked purchase times out, rolls back and releases its pooled connection (5954.1691ms)
✔ statement timeout rolls back the deduction and the pool remains usable (5247.3522ms)
✔ idle transaction termination rolls back and discards the dead connection (5843.6291ms)
✔ event REST lifecycle preserves catalog, filters and seat inventory (5188.7483ms)
✔ REST rejects malformed input, unsupported media and oversize requests consistently (5154.6647ms)
✔ catalog, filtered search and booking history are bounded and page in stable order (5155.5804ms)
✔ inventory and booking history persist through two fresh API processes (9124.4223ms)
✔ invalid inventory requests and empty searches never mutate persisted events (6909.2468ms)
✔ a database connection refusal produces a sanitized 503 (17.2356ms)
✔ PostgreSQL satisfies the shared repository contract (5687.7719ms)
✔ a failed booking insert rolls back the seat change and confirmed bookings block deletion (6044.8879ms)
✔ a stale purchase cannot overwrite inventory committed by another writer (4333.4031ms)
✔ migrations are repeatable and enforce PostgreSQL integrity (9811.4547ms)
✔ security headers, exact CORS allowlist and rate limits protect auth routes (4825.5349ms)
✔ books atomically and preserves the historical price after an event edit (5809.8715ms)
✔ invalid, insufficient and started purchases leave the database unchanged (4086.3937ms)
✔ a booking foreign-key violation rolls back an inventory deduction (3671.3663ms)
✔ a database exception after deduction rolls back both booking writes (3198.6434ms)
✔ only the owner can cancel once before the event starts (3510.3746ms)
✔ a database exception after restoration rolls back both cancellation writes (3445.0341ms)
✔ a colliding booking primary key rolls back the second deduction (3574.7114ms)
✔ PG_TEST_ADMIN_URL rejects hosted endpoints, redirects, and production mode (2.2719ms)
✔ PG_BENCH_ADMIN_URL rejects hosted endpoints, redirects, and production mode (0.4456ms)
✔ event validation normalizes the code without changing the input (1.9755ms)
✔ booking policy calculates totals and restores seats without mutating snapshots (1.609ms)
✔ domain rejects overflow, invalid quantities and the exact start boundary (1.1116ms)
✔ API config requires a canonical JWT key and validates ports and origins (3.4132ms)
✔ shutdown drains a pending response and closes database resources exactly once (3076.4708ms)
✔ the JWT adapter keeps the configured key stable when the input buffer changes (15.5106ms)
✔ pool config requires a PostgreSQL URL and a positive bounded pool size (2.8579ms)
✔ transaction pooler mode omits direct-session startup settings (0.3426ms)
✔ a failed rollback discards the client and preserves the original error (3.1236ms)
✔ staging guard requires separate and internally consistent Neon endpoints (6.6179ms)
ℹ tests 74
ℹ suites 0
ℹ pass 74
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 66245.6104
```
