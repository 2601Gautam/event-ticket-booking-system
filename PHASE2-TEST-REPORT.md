# Phase 2 test execution report

Executed on Windows with Node.js 24.16.0 and a dedicated native PostgreSQL 18.3 server. The integration cases create isolated, randomly named databases with deterministic event, time and actor fixtures. The restart scenario launches three separate application processes against the same database. It verifies inventory and history after each restart, including a sold-out rejection and seat addition followed by cancellation.

## Requirements reviewed

| Area | Assertions |
|---|---|
| Events | Create and update code uniqueness, including case-insensitive collisions and unchanged data after a collision. Validated IDs, archived-event visibility, and prevention of deletion while confirmed bookings exist. |
| Catalog queries | Upcoming and sold-out visibility, past event exclusion, empty results, combined filters, literal text matching, and inclusive date and price boundaries. |
| Inventory | Invalid quantities and capacity overflow, mixed booking and seat addition, overlapping event edit and cancellation, and available seats plus confirmed tickets equalling capacity after valid and rejected operations. |
| Booking | Insufficient seats, invalid quantities, past events and the exact start time, stored purchase records, historical price preservation, cancellation ownership, and rejection of repeat cancellation. |
| Storage | Memory and PostgreSQL repository parity, repeatable migrations, primary and foreign keys, nullable-field restrictions, integral quantities, finite timestamps, bounded money, and status constraints. |
| Failures | Constraint rollback, trigger failures before booking or cancellation writes and after the cancellation status write, private internal errors, sanitized 503 for connection refusal, and graceful connection cleanup. |
| Scope | Phase 1 regressions run alongside Phase 2. Authentication, admin authorization and frontend acceptance belong to later phases. The few overlapping mutations verify correctness and do not constitute contention or load testing. |

The outage and asynchronous seat-validation regressions were executed in the red state before their fixes. Type checking passed. See [the coverage report](PHASE2-COVERAGE.md) for measured coverage.

## Test output

```text
✔ books one or multiple tickets and records the purchase (4.8767ms)
✔ rejects invalid quantities and insufficient seats without changing inventory (1.8466ms)
✔ rejects bookings for past events and at the start instant (0.4582ms)
✔ rejects totals outside the safe integer range without deducting seats (0.3076ms)
✔ lists only the acting user’s purchases and preserves the booked total (0.6882ms)
✔ cancels a booking, restores inventory, and keeps the original purchase in history (0.9246ms)
✔ rejects duplicate cancellations without restoring seats again (0.4694ms)
✔ rejects cancellation at or after event start without changing the purchase or seats (0.4477ms)
✔ rejects cancellation by another user and an unknown booking without changing stored state (0.4557ms)
✔ rejects cancellation when restoring seats would exceed the safe integer range (0.3953ms)
✔ the composition root shares inventory and injects clock, identity, and IDs (6.2312ms)
✔ composition rejects an empty user with a stable error code (0.7557ms)
✔ repeated injected IDs cannot overwrite existing events or purchases (0.6956ms)
✔ create assigns distinct IDs and rejects duplicate codes (6.6017ms)
✔ reject invalid details (1.7638ms)
✔ edit details atomically and preserve identity (2.8236ms)
✔ delete releases code and rejects missing events (0.6406ms)
✔ seat additions require positive whole numbers (0.6665ms)
✔ upcoming excludes the start instant and includes sold-out events (0.5195ms)
✔ combine text, category, inclusive date and price filters (0.634ms)
✔ memory satisfies the shared repository contract (5.7118ms)
✔ confirmed bookings block event deletion and cancelled history survives deletion (6.8736ms)
✔ available seats plus confirmed tickets tracks capacity through mixed operations (1.5465ms)
✔ rejects seat additions that would prevent a future cancellation (0.4541ms)
✔ search defaults to upcoming events and supports one-sided bounds (0.5184ms)
✔ rejects non-text event details and a fractional timestamp before saving (0.5077ms)
✔ changing event codes releases the old code and keeps the new code reserved through bookings (0.6149ms)
✔ catalog and booking use cases preserve capacity when mutations overlap (3265.3967ms)
✔ a failure after the booking status write rolls back both changes (2356.6904ms)
✔ booking endpoints enforce actor ownership and preserve price and history (2915.6859ms)
✔ booking rejects started events and unexpected database errors remain private (2323.7456ms)
✔ event REST lifecycle preserves catalog, filters and seat inventory (2855.5772ms)
✔ REST rejects malformed input, unsupported media and oversize requests consistently (2323.3818ms)
✔ inventory and booking history persist through two fresh API processes (5192.878ms)
✔ invalid inventory requests and empty searches never mutate persisted events (1228.5449ms)
✔ a database connection refusal produces a sanitized 503 (23.5696ms)
✔ PostgreSQL satisfies the shared repository contract (3287.9635ms)
✔ a failed booking insert rolls back the seat change and confirmed bookings block deletion (2310.1074ms)
✔ a stale purchase cannot overwrite inventory committed by another writer (1231.938ms)
✔ migrations are repeatable and enforce PostgreSQL integrity (3342.2855ms)
✔ books atomically and preserves the historical price after an event edit (3322.5786ms)
✔ invalid, insufficient and started purchases leave the database unchanged (2301.232ms)
✔ a booking foreign-key violation rolls back an inventory deduction (1141.5236ms)
✔ a database exception after deduction rolls back both booking writes (1494.1263ms)
✔ only the owner can cancel once before the event starts (648.2138ms)
✔ a database exception after restoration rolls back both cancellation writes (697.1491ms)
✔ a colliding booking primary key rolls back the second deduction (499.6733ms)
✔ event validation normalizes the code without changing the input (2.1099ms)
✔ booking policy calculates totals and restores seats without mutating snapshots (3.0771ms)
✔ domain rejects overflow, invalid quantities and the exact start boundary (1.4876ms)
✔ local config requires a fixed actor and rejects production or invalid ports (5.3337ms)
✔ shutdown drains a pending response and closes database resources exactly once (3105.3681ms)
✔ pool config requires a PostgreSQL URL and a positive bounded pool size (3.9125ms)
ℹ tests 53
ℹ suites 0
ℹ pass 53
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10862.095
```
