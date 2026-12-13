# Phase 1 performance baseline

The original and indexed engines each completed 189 measured runs and 699,300 timed operations, with zero unexpected failures and all inventory checks passing. The event-code index improved creation throughput from 1,227 to 470,798 operations per second in the largest measured case. The benchmark measured that gain on this host and workload.

## Reproduction

- Original engine and benchmark commit `0dcaed1669eba6444236091378c5a12343e0db07`. [Raw baseline](../benchmarks/results/phase1/benchmark-baseline.json)
- Indexed engine commit `0284266e761b33d2373b9f89386c9d38d4ffeace`. [Raw indexed results](../benchmarks/results/phase1/benchmark-indexed.json)
- Both runs started from clean working trees on December 11, 2026. Windows 10.0.26300 x64, AMD Ryzen 7 5800HS, 16 logical CPUs, 16539348992 bytes RAM (15.4 GiB), Node v24.16.0, V8 13.6.233.17-node.49.
- On the current branch use `node --expose-gc benchmarks/phase1.mjs benchmark-output.json`. To reproduce the historical measurements at the original commits, run `node --expose-gc benchmark.mjs benchmark-output.json`. The harness exits with an error if a measured run has an unexpected operation failure or fails its inventory check.
- The full matrix pairs each of 100, 1,000 and 10,000 initial events with each of 100, 1,000 and 10,000 sequential operations for all seven workloads. Each workload at each catalog size has a 100-operation warm-up and three fresh measured runs per operation count. Catalog setup, history preload, explicit GC and correctness checks are outside the timed loop. Seed 20261211 controls event selection. UUID values are generated normally and do not control selection.
- Creation grows the initial catalog. Event retrieval lists upcoming events. Search combines name, venue, category, date and price bounds. Booking purchases one ticket. Cancellation preloads one purchase per timed cancellation. History preloads one purchase per initial event in count, assigned to seeded events. Mixed operations are 75% purchases and 25% FIFO cancellations.
- The paired matrix stops at 10,000. At 100,000 events the original uniqueness scan would make repeated fresh catalog setup quadratic. The largest 100,000-by-100,000 search case would also inspect 10 billion events per repetition. This baseline provides no timings at 100,000 events or operations.

Latency measures individual calls with a monotonic clock. Each reported percentile uses nearest rank within a run. Tables average the three run statistics, including the three percentiles. Throughput uses elapsed wall time for the loop, including timing and sampling overhead. CPU is process user plus system time divided by wall time, expressed relative to one logical core. Background runtime threads and timer granularity can push short-run ratios above 100%. Memory columns average each run's sampled peak process RSS and used JavaScript heap, sampled every 100 operations. The raw results also retain before and after snapshots. These are process measurements affected by GC and allocation history, and sampling can miss transient peaks.

The oracle compares the expected remaining seats to observed seats per event and checks catalog size, booking history size and cancelled-record count after every run. The unit suite also exercises rejected operations and intermediate inventory states. All 23 regression tests passed after indexing.

## 10,000 initial events and 10,000 operations

### Original

| Workload | Mean ms | p50 ms | p95 ms | p99 ms | Ops/s | CPU % | RSS MiB | Heap MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| create | 0.82124 | 0.73740 | 1.53133 | 1.96897 | 1227 | 99.4 | 224.9 | 98.4 |
| retrieve | 0.10686 | 0.09877 | 0.16070 | 0.21017 | 9375 | 100.4 | 203.3 | 77.6 |
| search | 0.84753 | 0.96087 | 1.12437 | 1.29150 | 1179 | 99.3 | 203.8 | 77.5 |
| book | 0.00252 | 0.00230 | 0.00400 | 0.00753 | 369076 | 113.4 | 206.1 | 26.0 |
| cancel | 0.00159 | 0.00140 | 0.00290 | 0.00427 | 555459 | 87.1 | 208.9 | 24.9 |
| history | 0.10071 | 0.08907 | 0.14603 | 0.19577 | 9888 | 99.9 | 214.0 | 84.3 |
| mixed | 0.00160 | 0.00140 | 0.00267 | 0.00507 | 601229 | 85.1 | 213.9 | 24.0 |

### Indexed

| Workload | Mean ms | p50 ms | p95 ms | p99 ms | Ops/s | CPU % | RSS MiB | Heap MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| create | 0.00198 | 0.00163 | 0.00320 | 0.00493 | 470798 | 123.2 | 202.1 | 32.6 |
| retrieve | 0.10032 | 0.08913 | 0.14810 | 0.22980 | 9925 | 99.7 | 200.7 | 82.2 |
| search | 0.77502 | 0.77047 | 1.06900 | 1.29763 | 1319 | 99.3 | 200.7 | 82.3 |
| book | 0.00294 | 0.00247 | 0.00487 | 0.00847 | 316271 | 98.0 | 201.6 | 30.8 |
| cancel | 0.00168 | 0.00147 | 0.00320 | 0.00503 | 533399 | 108.4 | 203.5 | 30.8 |
| history | 0.15005 | 0.14413 | 0.19823 | 0.30827 | 6644 | 98.9 | 207.7 | 88.9 |
| mixed | 0.00287 | 0.00250 | 0.00463 | 0.00853 | 324435 | 119.5 | 207.6 | 29.3 |

## Scaling at 10,000 operations

| Workload | Original mean ms at 100 / 1,000 / 10,000 events | Indexed mean ms at 100 / 1,000 / 10,000 events |
|---|---|---|
| create | 0.21140 / 0.26695 / 0.82124 | 0.00233 / 0.00173 / 0.00198 |
| retrieve | 0.00200 / 0.00968 / 0.10686 | 0.00134 / 0.01028 / 0.10032 |
| search | 0.00928 / 0.06167 / 0.84753 | 0.00625 / 0.05892 / 0.77502 |
| book | 0.00159 / 0.00138 / 0.00252 | 0.00142 / 0.00150 / 0.00294 |
| cancel | 0.00104 / 0.00089 / 0.00159 | 0.00077 / 0.00091 / 0.00168 |
| history | 0.00151 / 0.01035 / 0.10071 | 0.00123 / 0.01044 / 0.15005 |
| mixed | 0.00137 / 0.00124 / 0.00160 | 0.00111 / 0.00127 / 0.00287 |

The original save path copied and scanned the event map to detect duplicate codes. Each save took O(E) time and O(E) temporary references for E events, and bulk seeding from empty took O(E²) time. The index makes code lookup and maintenance expected O(1) per save for bounded code length, at a cost of O(E) retained index entries. The regression test covers code changes, rejected collisions, booking and cancellation writes, and code reuse after deletion.

Upcoming listing and search remain O(E) in time and temporary references. Search adds text normalization, substring matching and range checks. History retrieval scans O(B) bookings and allocates O(B) references, with B growing alongside E in this workload. At the largest indexed case, search remains the slowest workload at 1,319 operations per second. Booking and cancellation use expected O(1) map lookups and writes and retain O(B) booking records, including cancelled purchases. The history and mixed workloads were slower in the largest indexed trial. The change targets event saves and leaves those code paths intact, so these measurements alone cannot establish a regression caused by the index. GC, runtime warm-up, and fixed run ordering can affect comparisons. No cross-workload speedup is claimed.

## Phase 1 limits

Data lives in one Node process and disappears when it exits. The sequential engine provides no concurrent booking guarantees across workers or processes. Timings exclude network, serialization, authentication, and database costs. They also exclude restart and durability behavior. The baseline measures local service calls with one user and synthetic data, so it does not predict distributed production throughput.

## Database benchmark environments

Use Docker PostgreSQL and disposable databases for the primary Phase 2 comparisons. Record the image, host, resource limits, storage, pool settings, and workload. Keep results separate from the historical in-memory baseline and from any cloud measurement.

Later, use an isolated Neon project or benchmark branch with synthetic data and credentials that cannot access production. Report repeatable warm queries, connection checkout and fresh connection latency separately for pooled and direct endpoints. Record region, client location, compute configuration and time-to-first-query after verified compute suspension where applicable. Store cloud results separately and label network and cold-start measurements explicitly. No Neon measurements have been collected.

The measured local PostgreSQL campaign is available in the [Phase 2 performance report](phases/2/PHASE2-PERFORMANCE.md). Cloud measurements remain separate.

## Phase 2 review rerun

The Docker wrapper reproduced all 258 trials and 28,800 operations on the same PostgreSQL image and settings with the same seed. Both campaigns recorded 357 expected input rejections, zero unexpected errors, and zero inventory discrepancies. Mixed HTTP throughput at 10,000 events was 156.0 and 147.4 ops/s at 1 VU, and 547.7 and 533.3 ops/s at 50 VUs, in the original and review runs respectively. The original raw data remains the Phase 2 baseline. The variation reflects separate local runs and does not represent a code change.

## Phase 3 authentication and HTTP

The Phase 3 Docker baseline measured 192 protected and control trials totaling 25,200 requests with zero unexpected failures or inventory discrepancies. At 50 VUs, the same-campaign control measured 371.2 ops/s and 171.5 ms p95. Authenticated traffic measured 297.5 ops/s and 203.6 ms p95. The successful authenticated path adds a current-role database read. The later JWT-only optimization reduced single-user mean verification from 0.141 ms to 0.105 ms. Read-only staging pooled timing is reported separately from both Docker campaigns. [Phase 3 results and reproduction](phases/3/PHASE3-PERFORMANCE.md)

## Release benchmark reproduction

The Docker rerun reproduced 192 protected and control trials and 25,200 requests, with 318 expected input rejections, zero unexpected failures, and zero inventory discrepancies. The 120 authentication trials reproduced 870 expected rate-limit responses. Dataset seed, workload matrix, resource sampling and PostgreSQL image matched the baseline. The rerun included the reused JWT key and preceded the runtime factory wiring refactor, which was covered by the final regression suite. At 50 VUs, the rerun measured 392.5 control ops/s and 327.3 authenticated ops/s. Separate campaigns vary, so the original baseline remains the reference.

## Phase 4 concurrent workloads

The Docker campaign measured 123 trials and 146,459 requests with zero unexpected failures and zero inventory discrepancies. Single-process mixed traffic sustained 787.7 requests/s at 250 VUs within the documented thresholds. The 10-connection default remains in place. Higher connection counts at 100 VUs sometimes improved distributed throughput, but lengthened hot-event transactions and increased the backend connection budget. The limited Neon staging campaign stopped after a five-VU trial exceeded its p95 threshold. [Phase 4 methods, graphs and results](phases/4/PHASE4-STRESS.md)

[Phase 5 browser baseline, release comparison and workload definitions](phases/5/PHASE5-RELEASE.md). The browser measurements add rendering and network simulation to the earlier backend-only evidence.

[Phase 6 original baseline checkpoint](phases/6/PHASE6-BASELINE.md)

[Phase 6 engineering review](phases/6/PHASE6-REVIEW.md)

[Phase 7 caching decision and no-cache reference](phases/7/PHASE7-CACHE-DECISION.md)

[Phase 7 benchmark readiness and preserved no-cache results](phases/7/PHASE7-BENCHMARK.md)

[Phase 7 engineering review and scaling implications](phases/7/PHASE7-REVIEW.md)

[Managed Upstash experiment and correctness evidence](phases/7/PHASE7-UPSTASH-EXPERIMENT.md)

## Managed catalog cache experiment

Keep Redis disabled by default. On the 32-event staging fixture, repeated filtered reads halved SQL and improved p95 by 62.6%. Diverse searches saved no SQL and lost 43.3% throughput. Authentication still reads PostgreSQL on every request. Inventory checks and mutations stay inside PostgreSQL transactions. [Measurements](phases/7/PHASE7-MANAGED-RESULTS.md) · [Adapter and consistency model](phases/7/PHASE7-UPSTASH-EXPERIMENT.md)

## Phase 8 local replica experiment

With sixteen concurrent clients and a sixteen-connection aggregate budget, median throughput ranged from 541 requests/s on one replica to 888 on four with least connections. Eight with least connections yielded 770 requests/s. These short runs do not establish sustained capacity. [Trial ranges, tail latency, separate native smoke comparison and limitations](phases/8/PHASE8-SCALING.md)

## Phase 8 controlled budget comparison

At ten clients in short balanced trials, splitting two CPUs across four workers gave 566 versus 559 requests/s on one, while p95 increased from 26 to 59 ms. Eight workers with one CPU each gave 906 requests/s compared with 377 on one CPU. The latter comparison includes seven additional CPU allowances. The original 100-client sustained test failed on four replicas and passed on eight at 986 requests/s. After removing retries on explicit 503s, four workers passed three 15-second windows at 100 clients with 1,115 successful responses/s and 63 overload responses in 50,052 requests. See the [full report](phases/8/PHASE8-BENCHMARK.md) for the retry policy check, measured failures, resource costs, stop criteria and local-only scope. The earlier Phase 8 pilot used different inputs and remains separate.

The [Phase 8 release review](phases/8/PHASE8-REVIEW.md) confirms that the former 1,228 responses/s failure at 100 clients included only 478 successes/s. Report successful responses separately from rejection and failure counts. The controlled benchmarks already used keyed purchases. The frontend now supplies the same header. These measurements remain local API results and do not measure browser or hosted latency.

EC2 one-worker and two-worker trials remain pending verified eligibility, explicit approval and a verified deployment. [Protocol and stop conditions](../infra/ec2/README.md).
