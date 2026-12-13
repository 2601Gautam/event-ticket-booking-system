# Phase 8 • Local horizontal scaling

## Starting point

The annotated Phase 7 tag points to `e576110` (PR 9). Local main combined that release with the owner's local commits at `8fbf2df`. The original [deferral](../7/PHASE7-CACHE-DECISION.md) and the [managed pilot](../7/PHASE7-MANAGED-RESULTS.md) both stand. Repeated search benefited from the pilot, while warm listing p95 increased and low-reuse traffic lost throughput. The staging-only catalog adapter remained opt-in. It was disabled here. Redis has a separate purpose in this experiment. One attacker should consume the same authentication allowance regardless of which worker handles each request.

The original PostgreSQL row locks, current-role lookups, JWT validation and optional browser JWT cookie already worked without sticky sessions. The outstanding risks were per-process authentication counters, independent pools of ten, ambiguous purchase responses, and a lack of worker admission and health signals. Local catalog request coalescing only affects efficiency. It cannot authorize a purchase.

## Run the disposable lab

Use Node 24, Git and Docker Compose with Linux containers. Work from the repository root. The stack uses its own PostgreSQL 18.3 database in temporary storage, the existing migration SQL in order and a restricted runtime role. No ports for workers, PostgreSQL or Redis are published. The only host binding is `127.0.0.1:18088`. Check that port and the `172.29.84.0/24` subnet are free. Do not use this disposable stack to store real records.

```powershell
node infra/scale/setup.mjs
docker compose --env-file infra/scale/.env.local -f infra/scale/compose.yaml up -d --build --wait
node benchmarks/phase8-scale.mjs benchmarks/my-scale-run.jsonl
docker compose --env-file infra/scale/.env.local -f infra/scale/compose.yaml down
```

Setup runs once and refuses to overwrite the ignored secrets file. Use a fresh stack and a new output path for each run. The harness refuses nonempty Redis, changes only the dedicated project and uses synthetic records. It stops the local bridge and a worker during reliability checks. To repeat the in-flight shutdown test, bring the stack up again and substitute `node benchmarks/phase8-scale.mjs benchmarks/my-drain-run.jsonl --drain` before teardown. This mode creates a temporary trigger scoped to the synthetic event. It pauses the insert for three seconds, identifies the actual worker via PostgreSQL, signals it, verifies the insert is still waiting and replays the request on its peer.

For manual use set `$env:SCALE_REPLICAS='4'` before Compose startup and optionally `$env:BALANCER_DIRECTIVE='least_conn;'`. Leave the directive unset for round robin. Compose uses that replica count to divide the budget. Do not override the number independently with `--scale`. The harness manages both settings itself.

## Decisions and trade-offs

- **Routing.** Nginx OSS uses service DNS with a two-second resolution interval, shared upstream state, eight idle upstream connections per Nginx worker, one-second connect and twelve-second send/read inactivity timeouts. Passive failure detection marks a failed peer for three seconds. GET permits at most two attempts on connection failures, timeouts and selected upstream failures. [Proxy retry rules](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_next_upstream) are off for mutations. Transient errors remain possible during termination or DNS updates. Docker checks readiness for startup. Ongoing Nginx health detection is passive.
- **Identity and routing trust.** Use the same JWT signing key, issuer, policy and database across replicas. Browser sessions restore the signed JWT and recheck the account. Only the gateway address is trusted. It replaces forwarded IP and protocol and clears Forwarded. Local Docker NAT can collapse several clients into one IP bucket. Configure a real trusted ingress before any hosted rollout.
- **Distributed limits.** The default single-worker mode uses memory. Declaring multiple workers requires Redis. The local stack connects the existing Upstash SDK to [serverless-redis-http](https://github.com/hiett/serverless-redis-http) and real Redis 7. Atomic Lua increments fixed global and IP windows (60 per minute, 10 per 15 minutes) before parsing sign-up or login. A rolling sorted set reserves one of five failed or pending login slots per normalized account for 15 minutes. Successful login releases its own reservation. A failed release expires conservatively. HMAC keys conceal addresses and emails. Redis time controls account windows. The IP and global counters share one hash slot. Rotating the JWT secret also resets keyed buckets.
- **Failure policy.** Rejection returns 429 and a positive Retry-After in seconds. A counter failure denies new login or registration with 503. Each Redis call has a 500 ms deadline and SDK retries disabled. Protected APIs still require an authenticated role, and session restoration, logout and ordinary traffic have no counter dependency. This is authentication throttling and per-worker backpressure, not a general distributed traffic quota. Redis uses a 32 MB no-eviction limit here. Replacing the disposable Redis instance loses counters. The outage test stopped its HTTP bridge and preserved the Redis data.
- **Purchases.** With a supplied [idempotency key](../../API.md), the service derives a UUIDv8 from SHA-256 over the verified owner, event and key. It checks the durable receipt under the event row lock in the existing READ COMMITTED transaction. This costs one lookup for keyed bookings and requires no new table or cache. The key lasts for the booking's lifetime. The API returns current booking status on replay. The frontend now sends one key per submission and still reconciles uncertain outcomes through history. No automatic purchase replay occurs. The event lock serializes competing purchases, cancellation locks the event before the booking and all inventory writes commit with the booking. A hot event remains serialized regardless of worker count.
- **Pool and overload.** The configured aggregate cap is 16 of 100 local PostgreSQL connections. Pools get floor(16 / replicas), respectively 16, 8, 4 or 2. Startup rejects infeasible shares and oversized overrides. Leave headroom for migrations, administration and any overlapping worker generations. This depends on correct replica declarations. The lab bounds acquisition at 5 s, locks at 2 s, statements at 5 s and idle transactions at 10 s. These are individual deadlines. They do not bound total transaction wall time. Current pg-pool checkout errors have no SQLSTATE, so their specific messages are mapped to 503 and covered by an integration test. Recheck on driver upgrades.
- **Service health.** Each API has one CPU and 192 MiB. At most 64 active HTTP requests per worker are admitted. Client disconnection frees the HTTP slot even if PostgreSQL is still finishing work. Live checks bypass admission. Readiness includes a PostgreSQL probe with a one-second query deadline after pool checkout. Redis is excluded so an outage leaves authenticated reads available. On SIGTERM the worker rejects new work, closes HTTP, drains outstanding responses and ends the pool. Compose allows 35 seconds. Application and gateway access logs correlate response status, elapsed time, request ID and worker without logging request bodies or URLs. No claim of uninterrupted availability during a hard crash.
- **Hosted constraints.** For a future Neon deployment use the pooled runtime URL, `PG_CONNECTION_MODE=transaction-pooler`, role-level timeouts and a separate direct migration role. Check actual database capacity, other consumers and deployment overlap before choosing a budget. A client pooler cannot increase the number of simultaneous database transactions that the underlying compute can execute.

## Regression checks

At runtime revision `207fa35`, TypeScript and the frontend production build passed. The [Node suite](../../../qa/phase8/regression.txt) passed 104 tests including local database, security and concurrency checks. Two managed Upstash tests were skipped by design. The [component suite](../../../qa/phase8/vitest.txt) passed 10 tests and [Playwright](../../../qa/phase8/browser.txt) passed 14 on a production build with a separate disposable PostgreSQL fixture. The browser suite exercises the standard API. The gateway harness separately exercises multi-worker behavior.

## Measured local results

[Complete gateway run](../../../benchmarks/results/phase8/phase8-verified.jsonl) at `23cad18`. One synthetic account, one contested event, 16 closed-loop clients. Each configuration warmed with 32 requests, then ran three trials of 160 requests each. Each trial reset 200 seats and issued 40 keyed purchases plus 40 each of listing, category search and detail reads. Every response was checked, including a unique request ID. The 3,360 measured requests had no unexpected statuses. Each run ended with 160 available and 40 confirmed. Post-trial runtime connection samples ranged from 15 to 16. These samples do not measure peak utilization.

| Replicas | Policy | Median requests/s | Range | Median trial p50 ms | p95 ms | p99 ms |
|---:|---|---:|---:|---:|---:|---:|
| 1 | Round robin | 541 | 520–575 | 11.78 | 120.87 | 158.27 |
| 2 | Round robin | 683 | 467–761 | 13.65 | 83.56 | 94.44 |
| 2 | Least connections | 831 | 711–832 | 9.53 | 62.51 | 97.24 |
| 4 | Round robin | 722 | 563–737 | 9.87 | 67.67 | 79.21 |
| 4 | Least connections | 888 | 839–1,075 | 14.68 | 27.06 | 38.85 |
| 8 | Round robin | 725 | 669–759 | 18.77 | 32.82 | 44.99 |
| 8 | Least connections | 770 | 762–807 | 19.99 | 26.92 | 30.63 |

Four workers with least connections led on median throughput. Eight had lower p99 but worse p50 and throughput. Least connections was worth testing because reads and contended writes occupy workers for different durations. Runs were short, in fixed order, and the aggregate CPU allowance grew with replica count. Keep round robin as the simple default until longer counterbalanced runs confirm a deployment choice. These figures cannot establish sustainable capacity.

All eight workers restored the same browser session and denied unauthorized event creation. Six workers participated in the shared login check. Spoofing forwarding headers did not reset the IP limit. Bridge downtime caused 503 at login while a protected read returned 200. After restart six probes returned 503 before the first preserved 429 at 1,917 ms. This measures one observed recovery, not a deadline.

Sixteen simultaneous keyed submissions produced one receipt. Twelve cancellations restored one seat. One hundred competing unkeyed requests sold ten seats and rejected ninety. A worker stop during a 20-request burst left one purchase. The separate [in-flight check](../../../benchmarks/results/phase8/phase8-drain-check.jsonl) confirmed a clean exit and one committed purchase after replay on a different worker. Its runtime was `207fa35` with the drain harness committed in `5a74dc0`.

Earlier diagnostic runs are excluded. [Gateway](../../../benchmarks/results/phase8/phase8-gateway.jsonl) and [local](../../../benchmarks/results/phase8/phase8-local.jsonl) stopped at discovery or configuration changes. The [first matrix](../../../benchmarks/results/phase8/phase8-matrix.jsonl) checked recovery too early, after 1.5 s. The [first drain attempt](../../../benchmarks/results/phase8/phase8-drain.jsonl) polled synchronously before the client dispatched. The harness now waits for discovery on independent connections, records recovery probes and yields before checking the pending insert.

### Separate native single-process smoke

Reproduce with `PG_BENCH_ADMIN_URL` targeting a dedicated local workload PostgreSQL server and `node benchmarks/phase4-stress.mjs benchmarks/my-smoke.json smoke`. The [before](../../../benchmarks/results/phase8/phase8-before.json) and [after](../../../benchmarks/results/phase8/phase8-after.json) runs used Windows PostgreSQL 18.3, Node 24.16, a ten-connection pool, and the existing direct harness. It bypasses Nginx and shared counters. Each version passed 24 trials across one and ten clients with zero discrepancies, overselling or unexpected failures.

| 10 clients | Median requests/s before → after | Median trial p95 ms before → after |
|---|---:|---:|
| One event | 256 → 317 | 62.47 → 42.27 |
| Distributed | 560 → 624 | 22.76 → 19.28 |
| Mixed | 879 → 742 | 12.81 → 16.94 |
| Flash | 538 → 483 | 17.44 → 19.22 |

Only 10–20 requests ran per ten-client trial. The mixed and flash regressions and the higher booking rates warrant longer repetitions before attributing any change to code. This harness and the container gateway serve different purposes.

## Free-service boundary

The owner selected local Redis only. No managed Redis or Neon tests ran for this experiment. No paid service, billing change or trial was requested. Published allowances do not verify account balances.

- [Upstash Redis Free](https://upstash.com/pricing/redis) lists 500,000 monthly commands, 250 MB data and 10 GB bandwidth. Before any future managed test verify the actual plan, remaining allowance and Lua command accounting. With approval for staging, set `APP_ENV=staging`, `AUTH_LIMIT_MODE=redis`, `STAGING_UPSTASH_REDIS_REST_URL` and `STAGING_UPSTASH_REDIS_REST_TOKEN` in the server's secret store. Set `DATABASE_URL` and `STAGING_DATABASE_URL` to the verified staging runtime target with TLS. Set `PRODUCTION_UPSTASH_REDIS_REST_URL` for the host exclusion check and verify isolation independently. Leave `EVENT_CACHE_ENABLED=false`. Shared mode rejects production. Hosted Lua compatibility and latency remain unverified.
- [Neon Free](https://neon.com/pricing) lists 100 CU-hours per project per month, 1 GB PostgreSQL storage per project and 5 GB monthly transfer per project. Frequent probes can keep compute active.
- [Render Free](https://render.com/docs/free) shares 750 monthly instance hours across the workspace and [does not support horizontal scaling on Free](https://render.com/docs/scaling). The measured deployments were local containers only.

### Follow-up measurement

The [controlled campaign](PHASE8-BENCHMARK.md) separates fixed and growing compute budgets and exercises sustained failures. Nginx now forwards an explicit 503 with Retry-After directly. Connection failures, timeouts, 502 and 504 still permit bounded GET failover. Mutation retries remain disabled.
