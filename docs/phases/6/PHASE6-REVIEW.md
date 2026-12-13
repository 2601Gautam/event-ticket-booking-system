# Phase 6 engineering review

The branch contains the measured v0.5.0 baseline and review documentation. The application, dependencies, Prisma schema, migrations and deployment configuration match the merged Phase 5 source. An optimized implementation and matched after run are outstanding. Treat this as a review checkpoint.

## Correctness and architecture

The unchanged REST contract retains authentication and role enforcement, per-owner booking history and pagination capped at 100 items. Events are ordered by start time and ID. History is ordered by booking time and ID. These tie-breakers provide deterministic order for a fixed dataset. Concurrent changes can shift offset positions between requests. PostgreSQL event locks and transactions still make booking and cancellation atomic. The baseline recorded zero unexpected errors and zero inventory discrepancies in 192 trials.

The controllers continue delegating to application services. Repository adapters own SQL, while domain logic owns quantity, historical price, cancellation and inventory rules. No new dependencies, infrastructure or privileges were introduced. Migration coverage comes from applying the existing Prisma history to disposable PostgreSQL during the regression suite.

## Performance and decisions

At 1,000 events PostgreSQL used existing indexes for ordering upcoming events and reading owner history. At 10,000 events the combined search used a sequential scan, rejected 9,693 rows by filter, hit 147 shared buffers and took 3.201 ms. The authored harness records the complete plans and three measured trials per case. [Original baseline](PHASE6-BASELINE.md) · [Raw plans and runs](../../../benchmarks/results/phase6/phase6-original.json)

Authenticated mixed throughput averaged 543.7 requests/s at 50 virtual users and 551.6 at 100. Mean trial p95 rose from 123.4 to 224.5 ms. As a retrospective comparison using mean trial p95 at most 150 ms and zero unexpected errors, 543.7 requests/s was the highest qualifying tested point. Short trials cannot establish sustained capacity.

Retain the existing partial upcoming-event index and composite owner-history index at this checkpoint. An indexed literal-substring candidate needs equivalent wildcard behavior and measured benefits at higher cardinality. Measure index bytes, mutation latency and plan behavior before adopting it. Cursor paging remains a candidate for deep traversal. Its ordering and compatibility require separate evaluation. There are no measured implementation deltas for response size, latency, write cost, index storage or throughput.

Neon staging and production host separation passed the existing guard. The direct staging hostname failed DNS resolution during the read-only probe. Cloud query measurements remain unavailable. The current data are insufficient to justify Redis. They show the work one search performs, while repetition, cache hit rate, database load avoided and tolerable staleness remain unmeasured.

The expanded workload matrix and dataset sizes above 10,000 remain open alongside the optimized run and release acceptance.

## Regression results

All 106 tests passed on the unchanged application. The run included 83 backend tests with zero skips, 3 frontend formatting tests, 10 component tests and 10 production-build Playwright tests. Backend type checking and the frontend production build passed. Backend coverage was 99.60% lines and 93.62% branches. Component coverage was 57.45% lines and 73.33% branches. Browser tests verified that competing purchases produce one last-seat booking and that concurrent cancellation restores that seat once. [Backend log](../../../qa/phase6/backend.txt) · [Browser log](../../../qa/phase6/browser.txt) · [Component coverage](../../../qa/phase6/component-coverage.json)
