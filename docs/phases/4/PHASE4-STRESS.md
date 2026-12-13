# Phase 4 stress and saturation testing

## Method

The Phase 3 campaign and the Phase 4 native PostgreSQL pre-optimization runs are preserved. This campaign uses the same booking transaction implementation and the existing deadlock-to-503 mapping. It does not compare workloads with different arrival patterns or inventory as if they measured a code improvement. [Phase 3 results](../3/PHASE3-PERFORMANCE.md) · [Phase 4 pre-optimization report](PHASE4-CONCURRENCY.md)

Node 24.16.0 ran on Windows on a Ryzen 7 5800HS with 16 logical CPUs and 15.4 GiB RAM. The local benchmark used Docker PostgreSQL 18.3, limited to six CPU cores and 4 GiB, with temporary storage. PostgreSQL reported 100 connections and 128 MB shared buffers. The dedicated database received the existing Prisma migrations and was removed at the end. API processes and the load driver used the same host. JWTs were generated before timing.

The deterministic schedule rotates through a fixed operation mix and event-selection formula. Fixtures have randomized identifiers to prevent collisions across runs. All numeric input, inventory, and operation mapping are consistent. Each trial resets inventory and booking history. Closed-loop VUs submit one request at a time. The main progression uses a 650 ms warm-up and two seconds of traffic in each of three measured runs, plus time to drain in-flight requests. The 10-seat flash sale uses a simultaneous one-request burst per actor. Throughput runs use capacity of one million seats per event. The bounded staging comparison uses one warm-up request and four measured requests per VU, three trials per level.

| Workload | Traffic |
| --- | --- |
| Hot event | Booking a single event with enough inventory for every request |
| Distributed | Booking across 100 events |
| Mixed | Listing, searching, booking, history and cancellation of bookings owned by that VU |
| Flash sale | One request per VU for ten seats, with expected stock rejections accounted for separately |
| Sustained | Three 15-second mixed trials after a 2.5-second warm-up |
| Two processes | Independent API processes and pools share the database, with requests rotating across processes |
| Duplicate requests | Idempotency keys are not implemented. The regression suite covers concurrent duplicate cancellation; the benchmark reconciles all successful booking IDs and cancellation effects against persisted rows. |

A level passes only if **every measured trial** stays within p95 ≤ 500 ms, p99 ≤ 1,000 ms, and unexpected errors ≤ 1%, with exact inventory reconciliation. Staging uses p95 ≤ 1,800 ms and p99 ≤ 3,000 ms with the same error threshold. Progression stops for a workload at the first failing level, retaining its measurements. These are benchmark acceptance thresholds selected for this experiment. They do not establish service commitments.

HTTP throughput includes completed rejections. Successful bookings per second are counted separately. Pool time measures connection checkouts for both authentication and transactions. VUs, concurrent checkouts and active database transactions are separate quantities. Transaction duration includes BEGIN through COMMIT or ROLLBACK. Locking statement latency includes SQL execution and the network round trip. Approximate aggregate lock-wait duration integrates the number of PostgreSQL sessions observed waiting on a lock at roughly 50 ms intervals. It can miss short waits and does not provide exact per-request lock durations. App CPU is summed across API children as a percentage of one core. App memory is peak sampled RSS per child. Docker CPU uses container cgroup deltas. Docker memory is the higher of the start and end cgroup readings, including cache. On very short bursts the observer overhead disproportionately affects CPU estimates. The Neon role cannot read managed compute CPU and memory metrics in this probe.

Local app workers use the disposable database credential. The staging guard verifies distinct production and staging endpoints before any connections. The staging probe creates temporary credentials with read and booking-write access, no table deletion or schema creation privileges, and configured role timeouts. Setup and cleanup use the staging direct connection. The benchmark uses only the staged pooled connection.

## Reproduction

From the repository root using Node 24, Docker and the installed project dependencies:

```powershell
pwsh -File benchmarks/run-phase4-stress-docker.ps1 -Output phase4-stress-local-rerun.json
node --env-file=.env benchmarks/phase4-stress.mjs phase4-stress-staging-rerun.json staging
python benchmarks/report-phase4-stress.py phase4-stress-local-rerun.json phase4-stress-staging-rerun.json benchmarks/figures
```

Run the staging command only with the existing separately configured Neon staging endpoint pair. The Python report script requires Matplotlib. To run the regression suite, set `PG_TEST_ADMIN_URL` to the dedicated loopback test administration URL from the [PostgreSQL setup](../../POSTGRESQL.md), then run `node --test --test-concurrency=4` and `npm run typecheck`. The campaign passed all **81 tests**, with zero failures and skips. [Regression execution report](../../../qa/phase4/PHASE4-STRESS-REGRESSION.txt)

## Capacity observed on local Docker

The single-process pool of 10 reached **787.7 requests/s and 240.0 successful bookings/s at 250 mixed VUs** in three 15-second trials. Mean trial p95 was 359.0 ms and p99 was 376.8 ms, with zero unexpected errors. All three sustained trials met the thresholds. In the ramp, mixed traffic first failed at 500 VUs, where throughput held near 800 requests/s while p95 rose to 677.9 ms. Treat 787.7 requests/s as the highest verified sustained mixed throughput in this campaign. Two-second peaks and the separate two-process run are shorter measurements.

| Workload, 10-connection pool | Last VUs within thresholds | Requests/s there | First failing VUs | Requests/s at failure | p95 at failure (ms) | p99 at failure (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hot, ample inventory | 50 | 232.1 | 100 | 236.5 | 492.9 | 845.4 |
| Distributed | 250 | 803.1 | 500 | 722.8 | 737.6 | 792.5 |
| Mixed | 250 | 804.3 | 500 | 799.8 | 677.9 | 690.4 |
| Flash sale | 250 | 490.4 | 500 | 481.6 | 956.5 | 985.1 |

Table values are means of trial metrics. At least one hot 100-VU trial exceeded 500 ms p95 even though the mean p95 was 492.9 ms. The last passing step bounds the observed threshold crossing with the first failing step. The progression stopped before 1,000 VUs because every workload crossed a threshold earlier.

The 250-VU sustained run reached 240 queued checkouts. Across its trials the API averaged about 103% of one CPU core and peaked near 215 MiB RSS. Database CPU averaged about 91% of one core and cgroup memory readings reached 290 MiB. Acquisition p95 was 203.5 ms and transaction p95 was 23.5 ms. The brief 100-VU two-process mixed comparison measured 1,055.8 requests/s and p95 188.3 ms using 20 connections across two processes. The corresponding single-process ramp averaged 789.5 requests/s and p95 144.2 ms. Both produced matching inventory. This comparison changes process count and total connection budget together. The two-process 100-user flash sale confirmed 10 bookings and rejected 90 for inventory in each trial.

![Load progression graphs](../../../benchmarks/figures/phase4-load.png)

## Pool sizing and transaction choices

In the dedicated 100-VU sweep, the 10-connection baseline reproduced the peak of 90 queued checkouts. On the hot row, dropping to 5 shifted the wait to acquisition and reduced locking statement p95 from 272.0 to 37.6 ms. Raising the pool to 30 reduced the peak client queue to 70, but locking statement p95 rose to 397.1 ms while throughput remained about 225 requests/s. Estimated aggregate lock waiting increased from 7.8 waiter-seconds per trial at pool 5 to 19.6 at pool 10 and 64.1 at pool 30. More admitted transactions increased time under contention. The original native PostgreSQL burst sweep showed the same queue-to-lock trade-off in a different workload and environment.

Distributed booking at 100 VUs recorded effectively zero sampled lock waiting in the 10-connection sweep. Its 88.6 ms acquisition p95 exceeded its 13.9 ms transaction p95. This is consistent with waiting behind the available capacity of the database and application path, without evidence of the same event-row bottleneck. The sweeps rotate configurations on one machine and are short, so differences between the ramp and sweeps should be treated as run-to-run variation.

Keep the default 10 connections per process. Five connections traded away distributed throughput. Higher counts increased contention without a repeatable general gain across workloads. Budget connections across all replicas and reserve capacity for migrations and operations. The earlier staging probe observed PostgreSQL's server limit of 901. The managed pooler's client and per-role or per-database backend allocation are separate limits that this campaign did not attempt to saturate.

The regressions exercised actual deadlock and timeout handling. The load runs did not observe natural deadlocks or timeout signals, so they do not estimate retry cost. No automatic retries, new locking strategies or runtime optimizations were added. The measured contention and the Phase 4 correctness baseline support preserving the event-row lock and the event-before-booking acquisition order. With no implementation change, a before/after optimization graph would imply a comparison that was never run. The pool graph compares actual configurations under the same workload instead.

![Pool sizing graphs](../../../benchmarks/figures/phase4-pool.png)

| Pool | Workload | Requests/s | HTTP p95 (ms) | Checkout p95 (ms) | Transaction p95 (ms) | Peak queued |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 5 | Hot | 226.6 | 459.3 | 356.5 | 42.9 | 95 |
| 10 | Hot | 227.0 | 544.8 | 336.2 | 277.1 | 90 |
| 20 | Hot | 205.7 | 800.4 | 331.4 | 426.4 | 80 |
| 30 | Hot | 225.4 | 690.8 | 261.5 | 402.3 | 70 |
| 5 | Distributed | 617.4 | 176.5 | 114.9 | 8.0 | 95 |
| 10 | Distributed | 692.7 | 153.7 | 88.6 | 13.9 | 90 |
| 20 | Distributed | 584.9 | 206.4 | 91.3 | 36.1 | 80 |
| 30 | Distributed | 716.2 | 158.7 | 57.3 | 39.8 | 70 |
| 5 | Mixed | 734.4 | 155.5 | 88.9 | 12.2 | 95 |
| 10 | Mixed | 750.4 | 153.1 | 78.8 | 23.8 | 90 |
| 20 | Mixed | 679.5 | 189.4 | 75.0 | 56.2 | 80 |
| 30 | Mixed | 822.1 | 158.0 | 46.6 | 64.7 | 70 |

The 30-connection mixed result was 9.6% higher in this three-trial sweep. HTTP p95 increased 4.9 ms, transaction p95 rose from 23.8 to 64.7 ms, and the configuration used triple the connection budget. The mixed result does not carry over to the hot-event workload or establish a reason to raise the shared default.

## Local reconciliation

Across 123 measured trials and 146,459 HTTP requests, the benchmark recorded 82,625 successful bookings, 16,737 successful cancellations and 2,850 expected stock rejections. All trials had zero unexpected errors, acquisition failures, inventory discrepancies, oversold seats, deadlocks, duplicate booking response IDs and duplicate successful cancellation effects. Booking and cancellation totals were checked against database rows after each measured workload. [Raw local trial data](../../../benchmarks/results/phase4/phase4-stress-local.json)

## Neon staging

The first attempt failed during setup with a DNS lookup error. The initial cleanup attempted a role operation that the staging administrator could not perform. A guarded direct connection found the one temporary role, revoked its specific grants and confirmed removal. The runner now revokes those grants explicitly. The first attempt never reached fixture insertion or workload execution.

The second attempt verified the temporary pooled role on a fresh connection with lock timeout 2 seconds, statement timeout 5 seconds and idle transaction timeout 10 seconds. The runtime role had neither booking deletion nor schema creation privileges. The staged campaign completed 72 HTTP requests, 24 bookings and 9 cancellations without unexpected errors or inventory discrepancies. The second five-VU trial had p95 of 1,937.1 ms, exceeding the 1,800 ms staging threshold. The runner stopped there, leaving 10 and 25 VUs untested on staging. It verified that all synthetic users and events and the temporary role were removed. Production endpoints were used only for local separation checks and received no connections.

| VUs | Local req/s | Neon req/s | Local p95 (ms) | Neon p95 (ms) | Local p99 (ms) | Neon p99 (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 121.6 | 2.9 | 17.2 | 766.8 | 17.2 | 766.8 |
| 5 | 408.0 | 7.3 | 17.8 | 1,187.7 | 18.7 | 1,346.4 |

These are matched request quotas and operation schedules from the same Windows client, with the local runs using Docker and the cloud runs using the Neon transaction pooler. The figures reflect round trips and possible connection setup in addition to database work. At five VUs, pooled application checkout p95 was about 0.1 ms, while transaction p95 over the cloud connection was 1,243.8 ms. The campaign cannot isolate the different cloud latency components or establish maximum cloud capacity. [Raw staging trial data](../../../benchmarks/results/phase4/phase4-stress-staging.json)

![Matched local and staging results](../../../benchmarks/figures/phase4-local-staging.png)
