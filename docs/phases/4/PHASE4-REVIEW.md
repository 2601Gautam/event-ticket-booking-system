# Phase 4 engineering review

## Release verification

The assessment requires a persistent authenticated catalog and booking API, accurate booked prices, positive whole ticket quantities, no bookings for started events, and owner-only cancellation with one inventory restoration. The regression suite covers these rules, admin permissions, event code conflicts in the active catalog, database constraints, atomic rollback, and preserved booking history. The established deletion policy archives the event, retains history, and releases the catalog code after deletion. The frontend remains outside this release.

The application uses the verified JWT subject and current database role. Tests include 100 distinct users competing for 10 seats, concurrent mutations across events, simultaneous booking and cancellation, seat additions and event edits, duplicate cancellation, ownership, injected failures and a real PostgreSQL deadlock. Separate API processes and independent pools successfully used one database. The 100-user two-process flash trials each produced exactly 10 bookings and 90 stock rejections. The stress campaign recorded zero overselling and inventory discrepancies in 123 local trials. [Baseline test output](../../../qa/phase4/PHASE4-BASELINE-TESTS.txt) · [Release suite](../../../qa/phase4/PHASE4-RELEASE-TESTS.txt) · [Stress report](PHASE4-STRESS.md)

Duplicate cancellations return a conflict and restore inventory at most once. Two valid booking POSTs are independent purchases, even if they have identical bodies. The server performs no automatic transaction replay and does not implement idempotency keys. A caller must reconcile its booking history before retrying a purchase whose outcome is unknown. Adding automatic replay without a durable idempotency contract could create an additional purchase after an ambiguous commit.

## SOLID and dependency review

| Principle | Assessment |
| --- | --- |
| Single responsibility | HTTP validation, authenticated actor resolution, booking policy, transaction orchestration and PostgreSQL persistence have separate owners. The transaction adapter alone handles commit, rollback and client disposal. |
| Open/closed | New read adapters and infrastructure can be wired at composition. The genuine inventory transaction remains a requirement for any persistent adapter. |
| Liskov substitution | The in-memory and PostgreSQL repositories share contract tests for common behavior. The single-user engine makes no database-transaction claim. Persistent substitutes must honor atomicity, lock ordering and conflict semantics. |
| Interface segregation | Booking and event use cases depend on their own repository operations. Only mutations that need multiple writes use transaction ports. |
| Dependency inversion | Domain rules depend on values and policies. Use cases depend on repository contracts, an actor, injectable clocks and ID generators. Express and pg are wired in outer modules. |

No Phase 4 runtime abstraction was added. The review found no duplicated booking policy to remove. The memory engine and database orchestration have different execution guarantees and share the domain calculations. The PostgreSQL transaction contains bounded database work and local domain computation. HTTP calls, password hashing and token verification are outside inventory transactions. Local lock, statement and idle-transaction defaults are 2 s, 15 s and 10 s, with a 5 s pool checkout deadline. The staging pooler role was verified at 2 s, 5 s and 10 s. These deadlines are scoped to checkout, SQL statements or idle state. They do not constitute a whole-request deadline. Rollback releases locks, and a connection on which rollback fails is discarded.

## Decision record

Keep PostgreSQL authoritative, with `READ COMMITTED`, event-row locking, event-before-booking lock order, and one transaction for the inventory and booking writes. The Phase 4 runtime change maps PostgreSQL deadlock victims to a sanitized `503 DATABASE_BUSY`. The observed SQLSTATE was reproduced in a failing API test before the fix. No mutation algorithm changed. [Concurrency ADR and baseline](PHASE4-CONCURRENCY.md)

Optimistic versioning could make sense for low-conflict writes but would add retry work to a hot event. A conditional decrement can reduce round trips but would still serialize writes on the same row and would need to preserve price and time validation, error semantics and booking history. Stronger isolation would add abort paths to invariants already exercised under row locking. Process-local locking cannot coordinate workers. Retain ten pool connections per process given queueing, hot-row latency and the connection budget. Durable idempotency and carefully scoped retry policies are future decisions.

Horizontal scaling can add independently composed API replicas while preserving PostgreSQL inventory authority. Redis can later serve read caching or shared rate-limit state through infrastructure wiring. Cached catalog availability may be stale and is unsuitable for inventory decisions. Size the aggregate pool budget across replicas, keep migration and operational capacity available, and use representative sustained tests before raising the budget.

## Performance and isolation

Phase 3 recorded 300.1 requests/s at p95 395.5 ms and 90 queued checkouts in its authenticated mixed benchmark at 100 VUs. The Phase 4 native burst baseline examined hot and distributed booking, with different workload shapes and inventory. The Phase 4 Docker stress campaign adds a sustained mix and a controlled pool sweep without a code optimization, so there is no optimized runtime measurement or cross-phase percentage claim.

At 100 VUs in equivalent runs, pool 30 yielded 822.1 mixed requests/s versus 750.4 at pool 10, a 9.6% increase, while mixed transaction p95 rose from 23.8 to 64.7 ms. Hot throughput stayed near 225 requests/s and HTTP p95 rose from 544.8 to 690.8 ms. The higher pool size is a measured alternative, with three times the per-process connection budget. The main local progression tested up to 500 VUs and stopped before 1,000 once each workload crossed its thresholds. The three sustained 250-VU mixed trials averaged 787.7 requests/s, with p95 359.0 ms, p99 376.8 ms and zero unexpected errors.

Staging uses a distinct endpoint pair checked against the production pair before connecting. Destructive local fixtures require a loopback administration URL. The bounded staging benchmark used temporary permissions, verified timeouts through the pooler and verified cleanup. One five-VU trial reached 1,937.1 ms p95 and stopped further increases under its 1,800 ms threshold. Staging server settings do not establish the managed pooler's usable runtime backend budget, and the measurements do not isolate network transit, connection setup or compute suspension. Production received no benchmark connections. [Local and staging measurements](PHASE4-STRESS.md)
