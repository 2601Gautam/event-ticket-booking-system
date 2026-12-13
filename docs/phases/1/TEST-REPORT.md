# Phase 1 test report

Node.js v24.16.0

Run from the repository root.

    node --test --experimental-test-coverage --test-coverage-lines=95 --test-coverage-branches=95 --test-coverage-functions=95

## Results

    ✔ books one or multiple tickets and records the purchase (4.3954ms)
    ✔ rejects invalid quantities and insufficient seats without changing inventory (1.023ms)
    ✔ rejects bookings for past events and at the start instant (0.3242ms)
    ✔ rejects totals outside the safe integer range without deducting seats (0.248ms)
    ✔ lists only the acting user’s purchases and preserves the booked total (0.6275ms)
    ✔ cancels a booking, restores inventory, and keeps the original purchase in history (0.5249ms)
    ✔ rejects duplicate cancellations without restoring seats again (0.3362ms)
    ✔ rejects cancellation at or after event start without changing the purchase or seats (0.4838ms)
    ✔ rejects cancellation by another user and an unknown booking without changing stored state (0.4618ms)
    ✔ rejects cancellation when restoring seats would exceed the safe integer range (0.3867ms)
    ✔ create assigns distinct IDs and rejects duplicate codes (6.3055ms)
    ✔ reject invalid details (1.1429ms)
    ✔ edit details atomically and preserve identity (0.8112ms)
    ✔ delete releases code and rejects missing events (0.4595ms)
    ✔ seat additions require positive whole numbers (0.8723ms)
    ✔ upcoming excludes the start instant and includes sold-out events (0.6149ms)
    ✔ combine text, category, inclusive date and price filters (1.2959ms)
    ✔ confirmed bookings block event deletion and cancelled history survives deletion (6.9249ms)
    ✔ available seats plus confirmed tickets tracks capacity through mixed operations (2.2584ms)
    ✔ rejects seat additions that would prevent a future cancellation (0.5298ms)
    ✔ search defaults to upcoming events and supports one-sided bounds (0.662ms)
    ✔ rejects non-text event details and a fractional timestamp before saving (0.5889ms)
    ℹ tests 22
    ℹ suites 0
    ℹ pass 22
    ℹ fail 0
    ℹ cancelled 0
    ℹ skipped 0
    ℹ todo 0
    ℹ duration_ms 320.5784
    ℹ start of coverage report
    ℹ ----------------------------------------------------------------
    ℹ file            | line % | branch % | funcs % | uncovered lines
    ℹ ----------------------------------------------------------------
    ℹ bookings.ts     | 100.00 |   100.00 |  100.00 | 
    ℹ events.ts       | 100.00 |   100.00 |  100.00 | 
    ℹ memory-store.ts | 100.00 |   100.00 |  100.00 | 
    ℹ ----------------------------------------------------------------
    ℹ all files       | 100.00 |   100.00 |  100.00 | 
    ℹ ----------------------------------------------------------------
    ℹ end of coverage report

[Phase 5 production browser, component and backend test reports](../5/PHASE5-RELEASE.md)

[Phase 6 regression verification](../6/PHASE6-REVIEW.md)

[Phase 7 regression results](../7/PHASE7-BENCHMARK.md#fresh-regression-verification)

## Phase 8

[Final verification and first-run exceptions](../../../qa/phase8-final/README.md) · [Performance and fault injection](../8/PHASE8-BENCHMARK.md)
