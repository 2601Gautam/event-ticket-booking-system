# Phase 2 review test execution

All 61 tests passed, with zero failures or skips. The suite runs Phase 1 regressions, shared repository contracts, domain and application tests, real PostgreSQL tests, and local REST tests. It covers all nine routes, pricing, capacity, ownership, cancellation, history, timeout and rollback paths, and persistence across restarts. Authentication, admin authorization and frontend tests belong to later phases.

Docker Compose started both local services. Prisma validated the schema and successfully deployed the migration. A second deploy found no pending migrations. Type checking passed.

```text
✔ books one or multiple tickets and records the purchase (7.0499ms)
✔ rejects invalid quantities and insufficient seats without changing inventory (1.2876ms)
✔ rejects bookings for past events and at the start instant (0.663ms)
✔ rejects totals outside the safe integer range without deducting seats (0.5266ms)
✔ lists only the acting user’s purchases and preserves the booked total (1.2459ms)
✔ cancels a booking, restores inventory, and keeps the original purchase in history (1.0054ms)
✔ rejects duplicate cancellations without restoring seats again (0.546ms)
✔ rejects cancellation at or after event start without changing the purchase or seats (0.5473ms)
✔ rejects cancellation by another user and an unknown booking without changing stored state (0.8663ms)
✔ rejects cancellation when restoring seats would exceed the safe integer range (0.7791ms)
✔ the composition root shares inventory and injects clock, identity, and IDs (8.7819ms)
✔ composition rejects an empty user with a stable error code (0.7541ms)
✔ repeated injected IDs cannot overwrite existing events or purchases (1.1756ms)
✔ create assigns distinct IDs and rejects duplicate codes (5.3582ms)
✔ reject invalid details (0.9544ms)
✔ edit details atomically and preserve identity (0.8236ms)
✔ delete releases code and rejects missing events (0.6252ms)
✔ seat additions require positive whole numbers (0.5617ms)
✔ upcoming excludes the start instant and includes sold-out events (0.499ms)
✔ combine text, category, inclusive date and price filters (0.6706ms)
✔ memory satisfies the shared repository contract (6.4598ms)
✔ confirmed bookings block event deletion and cancelled history survives deletion (4.9911ms)
✔ available seats plus confirmed tickets tracks capacity through mixed operations (1.0609ms)
✔ rejects seat additions that would prevent a future cancellation (0.3472ms)
✔ search defaults to upcoming events and supports one-sided bounds (0.4698ms)
✔ rejects non-text event details and a fractional timestamp before saving (0.3648ms)
✔ changing event codes releases the old code and keeps the new code reserved through bookings (0.3662ms)
✔ catalog and booking use cases preserve capacity when mutations overlap (2804.8928ms)
✔ a failure after the booking status write rolls back both changes (3062.8637ms)
✔ booking endpoints enforce actor ownership and preserve price and history (3061.376ms)
✔ booking rejects started events and unexpected database errors remain private (2980.7859ms)
✔ a blocked purchase times out, rolls back and releases its pooled connection (2966.4991ms)
✔ statement timeout rolls back the deduction and the pool remains usable (3251.0847ms)
✔ idle transaction termination rolls back and discards the dead connection (2453.4146ms)
✔ event REST lifecycle preserves catalog, filters and seat inventory (3086.7209ms)
✔ REST rejects malformed input, unsupported media and oversize requests consistently (2928.6857ms)
✔ catalog, filtered search and booking history are bounded and page in stable order (2610.2519ms)
✔ inventory and booking history persist through two fresh API processes (4244.4408ms)
✔ invalid inventory requests and empty searches never mutate persisted events (3638.7206ms)
✔ a database connection refusal produces a sanitized 503 (34.3355ms)
✔ PostgreSQL satisfies the shared repository contract (2476.2513ms)
✔ a failed booking insert rolls back the seat change and confirmed bookings block deletion (2541.1314ms)
✔ a stale purchase cannot overwrite inventory committed by another writer (3905.7371ms)
✔ migrations are repeatable and enforce PostgreSQL integrity (6279.4538ms)
✔ books atomically and preserves the historical price after an event edit (2565.8607ms)
✔ invalid, insufficient and started purchases leave the database unchanged (3853.3189ms)
✔ a booking foreign-key violation rolls back an inventory deduction (3078.1204ms)
✔ a database exception after deduction rolls back both booking writes (1820.6271ms)
✔ only the owner can cancel once before the event starts (1799.508ms)
✔ a database exception after restoration rolls back both cancellation writes (1622.4337ms)
✔ a colliding booking primary key rolls back the second deduction (1646.0509ms)
✔ PG_TEST_ADMIN_URL rejects hosted endpoints, redirects, and production mode (5.1927ms)
✔ PG_BENCH_ADMIN_URL rejects hosted endpoints, redirects, and production mode (0.7487ms)
✔ event validation normalizes the code without changing the input (4.477ms)
✔ booking policy calculates totals and restores seats without mutating snapshots (2.6284ms)
✔ domain rejects overflow, invalid quantities and the exact start boundary (2.8569ms)
✔ local config requires a fixed actor and rejects production or invalid ports (12.348ms)
✔ shutdown drains a pending response and closes database resources exactly once (3134.5439ms)
✔ pool config requires a PostgreSQL URL and a positive bounded pool size (3.8919ms)
✔ transaction pooler mode omits direct-session startup settings (0.3943ms)
✔ a failed rollback discards the client and preserves the original error (6.5151ms)
ℹ tests 61
ℹ suites 0
ℹ pass 61
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 26598.2995
```
