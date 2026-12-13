# Phase 4 concurrency baseline and decisions

## Correctness baseline

The untouched Phase 3 booking implementation passed all 20 local PostgreSQL tests, including the 15 existing regressions. A single burst of 100 distinct JWT users across two API instances and independent pools yielded exactly 10 confirmed bookings and 90 insufficient-seat rejections for a 10-seat event. Available inventory ended at zero. In that run p95 was 642.9 ms and p99 was 649.2 ms.

The matrix covers mixed quantities, independent event rows, simultaneous cancellation and booking, duplicate cancellation, seat additions, event edits including price changes, deletion racing with booking, and cancellation by a different user. Assertions check seat conservation against confirmed quantities, outcomes permitted by lock ordering, and booked prices under competing edits. Existing tests inject failures between writes and exercise statement, lock and idle transaction deadlines. An opposite lock order between two independent PostgreSQL sessions intentionally caused a real deadlock. PostgreSQL chose one victim and its inventory change rolled back.

The HTTP regression separately injects that same SQLSTATE during booking insertion, after seat deduction. It reproduced HTTP 500 in commit `599e168`. Commit `3e4165f` maps the error to a sanitized HTTP 503 `DATABASE_BUSY`. The test proves the booking row is absent, inventory is restored and a later request succeeds. This is error handling, with no changes to transaction duration or pool sizing.

## Local connection pool results

Node 24.16.0, native PostgreSQL 18.3 on Windows, Ryzen 7 5800HS, 16 logical CPUs and 15.4 GiB RAM. The script uses a disposable loopback database with the existing Prisma migrations. PostgreSQL reported 100 connections and 128 MB shared buffers. The baseline was measured on `36ef117` with Phase 3 runtime behavior.

Each configuration had one warm-up and three measured 100-request bursts with pre-generated JWTs and reset inventory. A hot event started with 10 seats. The distributed case used 100 events with 10 seats each. The timing columns show means of three per-trial results. Queue and lock counts are maxima. Acquisition includes authentication's user lookup and transactional checkouts. Transaction timing includes time waiting for locks on a checked-out client. Lock waiters are snapshots, sampled approximately every 10 ms.

| Pool | Workload | Requests/s | HTTP p95 (ms) | Acquisition p95 (ms) | Transaction p95 (ms) | Peak queued | Peak lock waiters |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | Hot | 394.3 | 233.5 | 144.7 | 16.2 | 95 | 4 |
| 10 | Hot | 475.3 | 198.9 | 121.0 | 42.0 | 90 | 9 |
| 20 | Hot | 469.1 | 198.0 | 113.4 | 64.4 | 80 | 19 |
| 40 | Hot | 451.1 | 209.2 | 97.8 | 94.9 | 60 | 39 |
| 5 | Distributed | 453.7 | 208.3 | 133.5 | 12.6 | 95 | 0 |
| 10 | Distributed | 490.2 | 193.4 | 112.2 | 26.9 | 90 | 5 |
| 20 | Distributed | 474.4 | 217.5 | 134.4 | 51.5 | 80 | 3 |
| 40 | Distributed | 498.3 | 191.4 | 82.7 | 73.1 | 60 | 0 |

All 24 measured trials had zero unexpected errors and zero inventory discrepancies. Hot trials each recorded 90 expected rejections. Distributed trials each recorded 100 successful bookings. Burst throughput counts all completed requests, including business rejections. The historical Phase 3 mixed API workload at 100 VUs recorded 300.1 ops/s, HTTP p95 395.502 ms, 10 busy and 90 queued. It used a different workload mix and is contextual evidence only.

Keep the per-instance pool at 10. Higher sizes moved much of the hot-event queue into PostgreSQL row-lock waits while consuming more backend connections. The modest distributed throughput difference at 40 accompanied a large increase in transaction p95. For multiple replicas, plan the aggregate pool budget across instances, allow headroom for background and administrative sessions, and validate it using checkout and lock telemetry under a representative sustained workload.

## Neon staging observation

The probe verified that the supplied stages and production endpoints were distinct before making any connection. It ran only short read-only transactions at concurrency 1 and 5, with three trials per setting. Both staging paths reported `max_connections = 901`, four superuser-reserved slots and zero additional reserved slots. The pooled path used four to five distinct PostgreSQL backends in each five-client batch. The direct path used five. These are server settings and observed backend counts. Neon documents a separate client-connection limit for its managed pooler. The probe neither saturated the pooler nor established the usable backend budget for the deployed runtime role. [Neon connection pooling FAQ](https://neon.com/faqs?a=41b27cc5-15e0-4808-97a8-06da1c9eebe0)

At concurrency five, client wall times ranged from 455 to 1,661 ms through the pooler and 271 to 1,132 ms through the direct endpoint. Both ranges include connection setup for new clients in the first five-client batch. The simple transactions included three round trips and did not touch booking data. These measurements do not isolate cold start, TLS, network transit or PgBouncer queuing individually. All booking workloads ran locally. Production was untouched.

## Transaction decisions

- Keep `READ COMMITTED` with pessimistic event-row locking. Booking locks before checking time, price and inventory. The seat update and booking insertion share a transaction. Cancellation locks the event before the booking, then rechecks ownership and status. Cancellation and restoration commit together. Event additions, edits and deletion use the same event lock. PostgreSQL protects inventory across processes.
- An atomic conditional decrement can reduce round trips for a straightforward purchase. It still serializes writes to a hot row and must return consistent price and event-state information, distinguish failed predicates, and preserve atomic booking history. The baseline did not justify replacing the current implementation.
- Optimistic version checks can avoid a pre-read lock in low-conflict paths. A hot event would generate conflicting updates and retries. Stronger isolation would add transaction abort paths without strengthening the measured invariants protected by existing locks.
- Retain the event-before-booking acquisition order. It removes a potential lock inversion between booking mutation paths. A deadlock can still arise through other database operations, so PostgreSQL rollback is surfaced as temporary contention.
- Defer automatic backoff and retries. Retry only a proven rolled-back transaction if a future workload warrants it. A disconnected client can face an ambiguous commit, and a repeat purchase can be legitimate. Request-level idempotency would need a durable per-user key, payload matching and replay semantics before advertising safe book retries.

## Reproduction

Set `PG_TEST_ADMIN_URL` and `PG_BENCH_ADMIN_URL` to dedicated loopback PostgreSQL administration URLs using the repository's local setup. Then run:

```powershell
node --test --test-concurrency=4
npm run typecheck
node benchmarks/phase4-pool.mjs phase4-pool-rerun.json
```

Use `node --env-file=.env benchmarks/phase4-neon.mjs phase4-neon-rerun.json` only with the existing staging and production endpoint configuration. Only the validated staging endpoints receive queries.

See [baseline tests](../../../qa/phase4/PHASE4-BASELINE-TESTS.txt), [final regression report](../../../qa/phase4/PHASE4-TEST-REPORT.txt), [local raw results](../../../benchmarks/results/phase4/phase4-pool-baseline.json) and [staging raw observations](../../../benchmarks/results/phase4/phase4-neon-observation.json).
