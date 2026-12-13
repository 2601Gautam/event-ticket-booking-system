# Managed staging benchmark measurements

Rates use total completions divided by total measured wall time. Latencies are pooled nearest-rank milliseconds. Three alternating-order trials per arm. SQL includes JWT actor lookups and transaction statements. Pool peaks are client-side samples at 5 ms intervals.

## 1 virtual user

| Workload | Cache | Requests/s | p50 ms | p95 ms | p99 ms | SQL | Catalog SQL | Hit % | Remote calls | Remote p95 ms | Busy / waiting peak |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| cold-list | off | 4.09 | 239.9 | 283.8 | 297.1 | 48 | 24 | — | 0 | — | 1 / 0 |
| cold-list | on | 3.04 | 240.2 | 780.0 | 782.2 | 27 | 3 | 87.5 | 27 | 452.1 | 1 / 0 |
| warm-list | off | 4.18 | 237.0 | 262.5 | 264.2 | 48 | 24 | — | 0 | — | 1 / 0 |
| warm-list | on | 4.87 | 181.6 | 283.3 | 390.7 | 24 | 0 | 100.0 | 24 | 116.5 | 1 / 0 |
| repeat-search | off | 3.10 | 240.7 | 826.1 | 1120.6 | 48 | 24 | — | 0 | — | 1 / 0 |
| repeat-search | on | 4.47 | 197.6 | 308.6 | 668.6 | 24 | 0 | 100.0 | 24 | 162.3 | 1 / 0 |
| diverse-search | off | 3.68 | 236.1 | 456.2 | 801.5 | 48 | 24 | — | 0 | — | 1 / 0 |
| diverse-search | on | 2.08 | 415.3 | 745.6 | 1301.1 | 48 | 24 | 0.0 | 48 | 192.1 | 1 / 0 |
| read-heavy | off | 2.99 | 255.9 | 690.5 | 904.4 | 60 | 21 | — | 0 | — | 1 / 0 |
| read-heavy | on | 2.31 | 221.5 | 793.4 | 2205.6 | 43 | 4 | 81.0 | 27 | 331.8 | 1 / 0 |
| write-heavy | off | 1.33 | 708.3 | 1748.0 | 2000.8 | 120 | 6 | — | 0 | — | 1 / 0 |
| write-heavy | on | 1.41 | 763.3 | 910.5 | 951.3 | 120 | 6 | 0.0 | 30 | 111.1 | 1 / 0 |
| redis-refusal | off | 3.53 | 238.7 | 357.2 | 786.0 | 48 | 24 | — | 0 | — | 1 / 0 |
| redis-refusal | on | 3.77 | 244.9 | 362.2 | 363.9 | 48 | 24 | 0.0 | 0 | — | 1 / 0 |
| overlap | off | 2.49 | 417.0 | 830.5 | 1655.1 | 96 | 12 | — | 0 | — | 2 / 0 |
| overlap | on | 2.19 | 581.6 | 1043.7 | 1854.9 | 93 | 9 | 25.0 | 33 | 211.7 | 2 / 0 |

| Workload | Change in requests/s | Change in p95 | SQL reduction |
|---|---:|---:|---:|
| cold-list | -25.6% | 174.9% | 43.8% |
| warm-list | 16.8% | 7.9% | 50.0% |
| repeat-search | 44.1% | -62.6% | 50.0% |
| diverse-search | -43.3% | 63.4% | 0.0% |
| read-heavy | -22.9% | 14.9% | 28.3% |
| write-heavy | 6.0% | -47.9% | 0.0% |
| redis-refusal | 6.6% | 1.4% | 0.0% |
| overlap | -12.1% | 25.7% | 3.1% |

Across 384 requests in 48 trials there were 0 unexpected errors, 66 acknowledged bookings, 0 detected stale observations in 222 checked listing responses, and 0 trials with inventory or booking-count mismatches.

First request of cold-start listing trials at 1 VU (off), ms: 242.1, 238.9, 223.1.

First request of cold-start listing trials at 1 VU (on), ms: 430.2, 617.4, 406.8.

Measured remote adapter calls: 213. Including warm-up and generation resets: 277. INFO and namespace cleanup are additional administrative requests. Provider billing and Lua subcommands are not inferred from client counters.

## Decision and limits

Keep the adapter opt-in on staging and disabled in production. Repeated category searches benefited on this route between the client and the two providers. Misses paid for a lookup, SQL and a fill, while successful writes added generation invalidation. On the repeated listing the average rate increased, yet p95 increased too. The write-heavy sample saved no SQL. Network variation in these short trials precludes attributing its apparent tail improvement to Redis.

A local API used live pooled Neon staging and managed Upstash staging. The benchmark required an empty staging catalog, inserted 32 synthetic events across four categories, warmed the five-connection pool and authenticated with a synthetic user. The two arms used the same dataset, page size, operation sequence, JWT checks and reset inventory. For overlap, each virtual user issued a read and booking together. For refusal, only the cache client's transport pointed to a refused loopback port. PostgreSQL remained on Neon. Staleness counts detect displays older than acknowledged bookings at request start. They cannot establish a global consistency bound.

Each trial here contains eight requests. Per-trial p95 is the maximum at that sample size. At 1 VU the cache-on read-heavy trial reached 2,206 ms and the cache-off write-heavy trial reached 2,001 ms, above the existing 1,800 ms staging p95 threshold. The service credentials exposed technical limits, but the additional spending allowance was unconfirmed. The 5, 10 and 25 VU tiers have no recorded measurements. No production target was contacted. Both campaigns recorded successful scoped cleanup.

## Reproduce

Use Node 24 from the repository root, set the existing staging-specific Neon and Upstash variables in an ignored environment file and provide a new output filename. Run the following commands. The first report was captured before the overlap workload was added, so its header records application commit 048ebf2 and its runner is b7558f4. The overlap runner is 22e6154.

~~~powershell
$env:PHASE7_WORKLOADS='cold-list,warm-list,repeat-search,diverse-search,read-heavy,write-heavy,redis-refusal'
node --env-file=.env benchmarks/phase7-managed.mjs fresh-main.jsonl 1
$env:PHASE7_WORKLOADS='overlap'
node --env-file=.env benchmarks/phase7-managed.mjs fresh-overlap.jsonl 1
node benchmarks/report-phase7-managed.mjs fresh-main.jsonl fresh-overlap.jsonl
~~~

The scoped cloud tests passed twice in the opt-in suite. The regular Node suite reported 93 passes and two opt-in skips, including the three frontend utility tests. Ten frontend component tests and ten production-build Chrome tests passed. Backend type checking and the frontend production build completed. Initial browser launches failed in the sandbox and on an occupied preview port. The successful run used separate ports. The first Redis preflight used an unsupported SDK INFO method and stopped before seeding. The runner now requests INFO over REST.

[Raw trials](../../../qa/phase7-experiment/managed-1vu.jsonl) · [Overlapping reads and writes](../../../qa/phase7-experiment/managed-overlap.jsonl) · [Node regression](../../../qa/phase7-experiment/full-regression.txt) · [Cloud integration](../../../qa/phase7-experiment/benchmark-cloud-tests.txt) · [Browser regression](../../../qa/phase7-experiment/browser-verified.txt)
