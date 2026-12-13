# Phase 8 • Horizontal scaling under load

[Reproduce the campaign](../../../benchmarks/scale8/README.md) · [Raw trials](../../../benchmarks/scale8/raw) · [All workload and gate results](../../../benchmarks/scale8/comparison.csv) · [Worker-level measurements](../../../benchmarks/scale8/workers.csv)

**Recommendation.** Retain round robin, the aggregate connection budget, shared login counters and PostgreSQL locking. With additional CPU available, four replicas are a reasonable starting point for another test. Restricting the whole API to two CPUs favors the simpler single worker for throughput. A redundant deployment may still be valuable for availability.

The final comparison includes 208 measured trials and 392,131 requests. It preserves 11,498 unexpected responses across all cells, including intentionally continued reporting of stopped trials, and 630 expected inventory rejections. The first failed four-worker validation accounts for 11,382 of those unexpected responses. The dedicated injected faults and authentication checks are separate.

## What was measured

All clients, Nginx OSS, Node APIs, Redis 7, the Redis HTTP bridge and PostgreSQL 18.3 ran locally. The Docker engine reported 16 logical CPUs, approximately 7.46 GiB memory and cgroups v2. The client ran in a separate container capped at two CPUs and 512 MiB. The API and client used the same Node 24 image. PostgreSQL had 384 MiB and a maximum of 100 connections. The API budget was 16 across all configurations, leaving separate room for instrumentation and administration. Authentication counters were shared. The event cache was off.

The previous [single-process and gateway baselines](PHASE8-SCALING.md) remain unchanged. The new series uses 1,000 events, 2,000 enrolled synthetic accounts, deterministic dates, prices, venues, categories, user assignment and keys. JWTs are issued before timing. All scaling comparisons use the new one-worker controls. The earlier one-event run on a host client used a different schedule.

**Stop rules.** For each independent load progression, stop after the first measured trial exceeding 350 ms p95, 900 ms p99, 1% unexpected responses, or reaching 90% of any API memory limit. Also stop at 95% of a worker CPU quota over trials of at least one second. Warm-ups are excluded from the capacity gates. Synthetic failure and rate-limit tests have their own expected outcomes. The configured closed-loop client sequence was 1, 10, 50, 100, 250, 500, 1,000 and 2,000. No series qualified to advance beyond 250. There is no capacity claim for the higher levels.

Each short workload has a five-client warm-up and up to three trials per level. Ordinarily each trial submits max(200, 3 × clients) requests. Flash sales issue one simultaneous request per client for ten seats. A VU sends at most one request at a time. One VU does not imply a dedicated PostgreSQL connection. Timings include the local HTTP client, gateway, API and database. Reads alternate between detail, filtered search and listing. Every non-flash event starts with capacity 100,000. Receipts and inventory are reset between trials. Every trial reconciles per-event remaining seats plus confirmed quantities, persisted rows versus distinct purchase responses, and cancellation counts. All purchases here are one seat each. There were no discrepancies or duplicate effects.

## Short balanced trials

The following are medians of three trials at ten VUs, with 50% reads and 50% keyed purchases across events. Gain is measured against the one-worker control in the same budget series. Efficiency is the throughput ratio divided by replica count. For fixed budgets this describes per-replica output, not the return on added CPUs. CPU cost divides total API cgroup CPU milliseconds by successful HTTP responses.

| API budget | Workers | Requests/s | Gain | Efficiency | p95 / p99 ms | CPU ms/success |
|---|---:|---:|---:|---:|---:|---:|
| Fixed | 1 | 559 | — | 100% | 26 / 43 | 2.39 |
| Fixed | 2 | 446 | −20.3% | 39.9% | 56 / 95 | 4.47 |
| Fixed | 4 | 566 | +1.3% | 25.3% | 59 / 66 | 3.59 |
| Fixed | 8 | 261 | −53.2% | 5.9% | 141 / 201 | 5.50 |
| Growing | 1 | 377 | — | 100% | 60 / 73 | 2.96 |
| Growing | 2 | 700 | +85.7% | 92.8% | 32 / 48 | 2.50 |
| Growing | 4 | 640 | +69.7% | 42.4% | 22 / 28 | 4.82 |
| Growing | 8 | 906 | +140.3% | 30.0% | 14 / 16 | 4.36 |

**Fixed resources.** Two CPUs and 3,072 MiB split across all workers. Four workers gave essentially the same throughput as one with higher tail latency. At eight, each process had a quarter CPU and two database connections. Aggregate API memory rose from 84 to 467 MiB. Dividing a fixed allowance created additional runtimes and isolated queues. The 1.3% difference is small relative to run variation.

**Growing resources.** Each worker received one CPU and 384 MiB. More resources improved short-trial throughput overall, with a dip at four workers. Measured aggregate API CPU rose from 1.01 to 3.82 cores and memory from 60 to 431 MiB. These gains include added hardware. Doubling worker count does not double database capacity.

![Throughput, tails, efficiency and resource use](../../../benchmarks/scale8/scaling.svg)

**Routing.** Round robin was the control. Under the fixed budget, least connections gave 355, 453 and 301 requests/s with 2, 4 and 8 workers respectively. At eight it reduced p95 from 141 to 85 ms. At two it increased p95 from 56 to 62 ms. Jain's fairness index for final responses at ten VUs was 1.000 for round robin, and 0.998, 0.990 and 0.982 for least connections. There is no general case for changing the default. The experiment ran in a fixed sequence on shared hardware.

The [first fixed two-worker recording](../../../benchmarks/scale8/raw/run-fixed-2.jsonl) sent every short-trial response to one worker. Docker health alone was insufficient. The [replacement](../../../benchmarks/scale8/raw/repeat-fixed-2.jsonl) requires three consecutive discovery batches matching the exact running container IDs and starts a fresh gateway. The replacement is used throughout. The raw pilot with unenrolled accounts and the corrected instrumentation check are also retained and excluded.

![Load and threshold crossings](../../../benchmarks/scale8/limits.svg)

## Bottlenecks by workload

Four workers shared two CPUs for the dedicated workloads. At ten clients the observed medians were as follows.

| Workload | Requests/s | Distinct purchases/s | p95 ms | Transaction p95 ms |
|---|---:|---:|---:|---:|
| Discovery, 90% reads | 232 | 23 | 97 | 91 |
| Distributed purchases | 432 | 432 | 51 | 13 |
| Single-event purchases | 294 | 294 | 91 | 85 |
| Simultaneous booking and cancellation | 308 | 154 | 97 | 93 |
| Ten submissions per purchase key | 455 | 46 | 35 | 24 |
| Ten-seat flash burst | 255 | 255 | 38 | 32 |

The event row is the serialization point. At ten clients, p95 for lock-taking SQL went from 2.34 ms distributed to 82.31 ms on one event. The longest directly observed pending lock in the hot workload at this level was at least 69.79 ms. Additional workers cannot parallelize the same inventory row. The protected transaction and lock order were retained. The read-heavy path also pays for authorization, the catalog query and larger serialized results. This campaign does not isolate their individual contributions.

The 250-request flash sold ten seats and returned 240 expected rejections. It stopped at 561 ms p95. A 100-client duplicate trial submitted 300 requests for 30 intended purchases and produced 30 bookings. Concurrent cancellation trials used distinct, pre-seeded owner receipts and competing purchases on the same event. The earlier [duplicate cancellation test](../../../benchmarks/results/phase8/phase8-verified.jsonl) remains separate.

## Sustained traffic and overload

Ten-client sets used three 10-second windows where the gates allowed. The four- and eight-worker growing configurations qualified for 15-second tests at 50 and 100 clients. The maximum passing median in the initial sustained series was **1,118 requests/s** on four workers at ten clients, with 13.4 ms p95. At 100 clients, eight workers completed three gated trials at a median **986 requests/s**, 493 new purchases/s, 142 ms p95 and 172 ms p99. Four workers at that level failed the first sustained trial. At 50 clients both passed, at 909 and 962 requests/s. Short trials and ten-to-fifteen second windows cannot establish production capacity or long-term stability.

![Sustained trials passing every gate](../../../benchmarks/scale8/sustained.svg)

The pool acquisition p95 on four workers rose from 0.047 ms at ten sustained clients to 44.6 ms at 50 and 109.9 ms at 100. At 100 the same aggregate budget split across eight workers recorded 9.95 ms. Queueing is highly sensitive to how long requests occupy each worker and how peers receive traffic. The sample does not justify spending more database connections.

### Respecting overload responses

On four workers at 100 clients, the [original sustained test](../../../benchmarks/scale8/raw/run-validation-4.jsonl) completed 1,228 responses/s but only **478 successful responses/s**. In its first 15-second trial, 11,182 requests returned 502 and 200 returned SERVICE_BUSY. All workers reached 60 waiting checkouts. The original GET policy let Nginx retry a 503 and count it against peer health. With a single failure sufficient for temporary exclusion, this can amplify pressure across peers. See the [Nginx retry semantics](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_next_upstream).

An isolated [two-worker regression check](../../../benchmarks/scale8/edge-check.mjs) measured two upstream calls for one busy GET. Removing only http_503 from the retry list reduced that to one and preserved Retry-After. Bounded failover for transport failures, 502 and 504 remains. Mutation retries remain off. A shared database outage can therefore surface immediately to a caller.

The [repeat](../../../benchmarks/scale8/raw/after-validation-4.jsonl) used the same four workers, one CPU and 384 MiB each, a 16-connection budget, identical seed, schedule and 15-second windows on a fresh lab database.

| Clients | Policy | Runs | Median successful requests/s | Median p95 / p99 ms | Unexpected |
|---:|---|---:|---:|---:|---:|
| 50 | Original | 3 | 909 | 152 / 261 | 0 of 40,559 |
| 50 | Revised | 3 | 1,049 | 83 / 199 | 0 of 45,368 |
| 100 | Original | 1 stopped | 478 | 219 / 386 | 11,382 of 18,635 |
| 100 | Revised | 3 | 1,115 | 145 / 236 | 63 of 50,052 |

All 63 revised failures were explicit overload responses. No 502 occurred. The revised set at 100 clients passed all gates with a median 1,116 total responses/s, 557 unique purchases/s and 0.126% aggregate unexpected responses. This is the highest passing median in the 15-second validation series. The original 10-second screen at ten clients was slightly higher. At 50 clients, observed throughput rose 15.4% and p95 fell 45.6%. Neither run there had overload responses, so those changes illustrate background variability. Only the reduction in upstream work on an explicit 503 was isolated experimentally. Different database churn, scheduling and unequal repetitions prevent attributing the full 100-client difference to the policy.

![Original and revised overload policy](../../../benchmarks/scale8/backpressure.svg)

## Failure injection and recovery

[Failure records](../../../benchmarks/scale8/raw/recovery.jsonl) used four workers sharing two CPUs. An event-specific disposable PostgreSQL trigger paused the insert after the seat update. The controller identified the worker through the database, signaled that container and replayed the keyed request on a peer. Recovery is measured to the first observed success after release or after the restart command completed. Restart time is shown separately. Probe cadence, Docker, passive failure detection and DNS affect these observations.

| Fault | Outcome | Restart command | Observed recovery |
|---|---|---:|---:|
| SIGTERM during insert | 201, clean exit, one receipt after replay, 225/225 reads passed | 397 ms | 2,541 ms |
| SIGKILL during insert | 502 interrupted the buyer, zero records before replay, one after, 265/265 reads passed | 460 ms | 5,264 ms |
| 250 ms database stall | 8/8 purchases committed | — | 8 ms |
| 2,250 ms database stall | 16 responses returned 503, 32 purchases committed | — | 75 ms |
| Redis HTTP bridge offline | 8/8 logins denied with 503, 32/32 authenticated reads passed | 690 ms | 2,754 ms to preserved 429 |

The stalls held an exclusive table lock in the disposable database. In the exhaustion case all four workers occupied their four slots and each recorded nine queued checkouts at peak. Checkout p95 reached 2,239 ms. The lock timeout fired before the checkout deadline. No failed purchase left a seat deduction. The Redis outage preserved the underlying counters. Loss of the Redis data itself would reset them. Failure injections are single observations.

![Recovery and shared authentication latency](../../../benchmarks/scale8/reliability.svg)

### Rate limits

Three bursts each sent 20 valid logins with distinct synthetic accounts and varying forwarded headers through four workers. Exactly ten succeeded per burst and ten returned 429. Each succeeding burst against the already exhausted bucket returned 20 rate-limit responses. IP keys initially had 899 seconds left. The test shortened only its own IP key to one second, verified expiry and logged in successfully. The 60-second global key expired naturally, with success observed after 60.23 s. Ten simultaneous invalid logins for one synthetic account produced five 401s and five 429s. The account TTL was checked without waiting 15 minutes. Every 429 was checked for positive Retry-After.

Each 20-request login burst issued 30 EVAL and ten ZREM commands. Each 20-request limited burst issued 20 EVAL. The raw INFO deltas also include operations inside Lua. Those command counts are local observations. They do not predict managed billing. Login p95 ranged from 508 to 1,063 ms, above the balanced workload target. The security test held load constant. It verified enforcement and does not certify authentication capacity.

A separate [loopback guard comparison](../../../benchmarks/scale8/raw/overhead.jsonl) interleaved 12 rejections per mode per trial across three trials. Median trial p50 increased from 1.82 ms in process to 5.42 ms with shared counters. The latter includes the HTTP bridge and Redis. Keep shared counters for multi-worker security even though they add latency.

![Memory and Redis rejection latency](../../../benchmarks/scale8/counter.svg)

## Measurement limits

The client uses nearest-rank percentiles. Summary tables use medians of trial statistics, with request-weighted error and rejection percentages. CPU and memory are sampled inside each API cgroup. Memory sums sampled worker peaks and can include page cache. A short window can straddle CPU quota periods. SQL acquisition includes connection creation. Pool peak counters are per worker, and the sum of their maxima is not a simultaneous queue sample. PostgreSQL activity and pending locks are polled at roughly 20 ms plus query time. Lock observations capture elapsed waits while visible and can miss short waits. Lock-taking SQL timings include driver, scheduling and execution. Zero observations do not prove zero waiting. Measurement overhead, periodic readiness probes, growing table churn and host scheduling may affect results. No isolated network transit time is inferred from an HTTP timing.

**Cloud results are unavailable by instruction.** The owner chose local-only tests. Neither Neon nor Upstash staging or production received traffic, and no resources were provisioned. A cloud comparison graph would lack a second dataset. The published [Neon Free](https://neon.com/pricing) and [Upstash Free](https://upstash.com/pricing/redis) limits were checked, but actual account balances were not verified. The local rates cannot be applied to hosted services.

## Regression evidence

The [Node test log](../../../qa/phase8-scale/backend.txt) records 108 passing tests and two explicitly skipped hosted Upstash checks. The run includes local PostgreSQL, security, transaction, replica and concurrency tests. [Vitest](../../../qa/phase8-scale/vitest.txt) passed ten component tests and [Playwright](../../../qa/phase8-scale/browser.txt) passed fourteen browser tests. TypeScript and the production frontend build passed. The browser suite uses the separate disposable local API fixture. The Nginx-specific integration check is separate and runs the actual template against two isolated HTTP fixtures.
