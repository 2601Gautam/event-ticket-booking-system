# Phase 1 checkpoint test report

Node.js 24.16.0. Run with `node --test --experimental-test-coverage`.

```text
✔ books one or multiple tickets and records the purchase (5.4274ms)
✔ rejects invalid quantities and insufficient seats without changing inventory (1.0312ms)
✔ rejects bookings for past events and at the start instant (0.3642ms)
✔ rejects totals outside the safe integer range without deducting seats (0.2682ms)
✔ lists only the acting user’s purchases and preserves the booked total (0.5191ms)
✔ cancels a booking, restores inventory, and keeps the original purchase in history (0.488ms)
✔ rejects duplicate cancellations without restoring seats again (0.3957ms)
✔ rejects cancellation at or after event start without changing the purchase or seats (0.5208ms)
✔ rejects cancellation by another user and an unknown booking without changing stored state (0.5322ms)
✔ rejects cancellation when restoring seats would exceed the safe integer range (0.3337ms)
✔ the composition root shares inventory and injects clock, identity, and IDs (5.9505ms)
✔ composition rejects an empty user with a stable error code (0.4147ms)
✔ repeated injected IDs cannot overwrite existing events or purchases (0.4393ms)
✔ create assigns distinct IDs and rejects duplicate codes (5.35ms)
✔ reject invalid details (0.5302ms)
✔ edit details atomically and preserve identity (0.5022ms)
✔ delete releases code and rejects missing events (0.3789ms)
✔ seat additions require positive whole numbers (0.4355ms)
✔ upcoming excludes the start instant and includes sold-out events (0.4716ms)
✔ combine text, category, inclusive date and price filters (0.6848ms)
✔ confirmed bookings block event deletion and cancelled history survives deletion (5.7467ms)
✔ available seats plus confirmed tickets tracks capacity through mixed operations (1.2627ms)
✔ rejects seat additions that would prevent a future cancellation (0.3494ms)
✔ search defaults to upcoming events and supports one-sided bounds (0.4755ms)
✔ rejects non-text event details and a fractional timestamp before saving (0.472ms)
✔ changing event codes releases the old code and keeps the new code reserved through bookings (0.4117ms)
✔ event validation normalizes the code without changing the input (2.2496ms)
✔ booking policy calculates totals and restores seats without mutating snapshots (1.9706ms)
ℹ tests 28
ℹ suites 0
ℹ pass 28
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 316.1488
ℹ start of coverage report
ℹ ---------------------------------------------------------------------
ℹ file                 | line % | branch % | funcs % | uncovered lines
ℹ ---------------------------------------------------------------------
ℹ bookings.ts          | 100.00 |   100.00 |  100.00 | 
ℹ events.ts            | 100.00 |   100.00 |  100.00 | 
ℹ memory-store.ts      | 100.00 |   100.00 |  100.00 | 
ℹ src                  |        |          |         | 
ℹ  bookings            |        |          |         | 
ℹ   booking-service.ts | 100.00 |   100.00 |  100.00 | 
ℹ   booking.ts         | 100.00 |   100.00 |  100.00 | 
ℹ  events              |        |          |         | 
ℹ   event-service.ts   | 100.00 |   100.00 |  100.00 | 
ℹ   event.ts           | 100.00 |   100.00 |  100.00 | 
ℹ  index.ts            | 100.00 |   100.00 |  100.00 | 
ℹ  infrastructure      |        |          |         | 
ℹ   memory-store.ts    | 100.00 |    95.00 |  100.00 | 
ℹ  shared              |        |          |         | 
ℹ   engine-error.ts    | 100.00 |   100.00 |  100.00 | 
ℹ ---------------------------------------------------------------------
ℹ all files            | 100.00 |    99.07 |  100.00 | 
ℹ ---------------------------------------------------------------------
ℹ end of coverage report
```
