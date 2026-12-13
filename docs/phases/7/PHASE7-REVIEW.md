# Phase 7 engineering review

The release decision is to defer Redis. Assessment-facing application code, dependencies, migrations and environment configuration match v0.6.0. Controllers delegate to application services and the PostgreSQL adapter holds transaction and infrastructure concerns. Independent API instances continue to rely on PostgreSQL for seat counts and historical prices. Authentication and ownership are checked through the existing API path.

All 106 local regression tests passed, including security, migration, transaction rollback, last-seat and competing-cancellation cases. Backend type checking and frontend production build passed. [Regression logs](PHASE7-BENCHMARK.md#fresh-regression-verification)

## Measured bottlenecks

At 10,000 events, combined search examined all 10,000 rows and took 3.201 ms in the captured query plan. Authenticated list and search consumed two SQL calls per request. Mixed throughput increased from 543.75 to 551.63 requests/s between 50 and 100 virtual users, while mean trial p95 increased from 123.38 to 224.45 ms. The 192 original trials recorded zero unexpected errors and inventory discrepancies. The benchmark uses repeated fixed list and search parameters and cannot estimate cross-user cache reuse. [Baseline tables](PHASE7-BENCHMARK.md) · [Query plans and raw results](../../../benchmarks/results/phase6/phase6-original.json)

## Caching and deployment decision

The first upcoming page is the candidate to measure first. Search and deeper pages can have high key cardinality. Event detail freshness depends on purchase and cancellation activity. Owner-scoped history remains outside the proposed shared cache. There is no server-side shared cache, so cache keys, TTLs, stampede controls, eviction bounds, fallbacks and Upstash resource use have no implementation or measured results at this checkpoint. No before-and-after latency, query reduction or hit ratio is available.

A future trial would need canonical public query keys, bounded key cardinality, a TTL capped by the next event start, and invalidation after committed writes with protection against stale repopulation. It would also need to record stale displays and check authorization before serving cached reads. Booking and cancellation would continue using current PostgreSQL state. Use separate staging and production Upstash resources only if the trial justifies an integration. No Upstash resources or credentials were configured here.

Before adding API instances, measure the aggregate database connection budget and checkout queue under the expected read/write mix. The current short tests do not establish sustained throughput. Move shared caching forward only with a measured request distribution, acceptable staleness and an observed reduction in database work.
