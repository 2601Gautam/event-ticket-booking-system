# Phase 7 no-cache benchmark and readiness report

The Phase 7 branch has no Redis adapter or cache configuration following the evidence review in PHASE7-CACHE-DECISION.md. Redis-enabled tests, TTL and failure experiments, before-and-after graphs, and cache metric deltas need a runnable candidate. No Upstash environment configuration was available for this run. No local-to-cloud comparison was made.

The table below derives from the preserved Phase 6 raw results. The application implementation matches that run. Reproduce the table with node benchmarks/phase7-reference.mjs. Measures are means of trial statistics. The original harness repeats a fixed search filter and list page. Its mixed case rotates six operations evenly. These workloads quantify the cost of the tested paths, but cannot estimate realistic search hit rates, invalidation churn, or staleness. The fixed-query results also overlap with reuse already handled by the frontend query cache within one session.

Source commit: cacbf67178f909da3a9794ddbbf72b70fa9a7401
| Events | Operation | VUs | Requests/trial | Trials | Requests/s | Mean ms | p50 ms | p95 ms | p99 ms | SQL/request | Unexpected errors | Inventory discrepancies |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | list | 1 | 100 | 3 | 288.15 | 3.56 | 3.49 | 4.47 | 5.31 | 2.00 | 0 | 0 |
| 100 | search | 1 | 100 | 3 | 549.80 | 1.82 | 1.77 | 2.38 | 2.74 | 2.00 | 0 | 0 |
| 100 | mixed | 1 | 100 | 3 | 318.99 | 3.14 | 3.08 | 4.09 | 5.09 | 4.29 | 0 | 0 |
| 1000 | list | 1 | 100 | 3 | 272.04 | 3.68 | 3.64 | 4.50 | 4.85 | 2.00 | 0 | 0 |
| 1000 | search | 1 | 100 | 3 | 370.45 | 2.73 | 2.68 | 3.49 | 4.01 | 2.00 | 0 | 0 |
| 1000 | mixed | 1 | 100 | 3 | 260.57 | 3.84 | 3.76 | 4.84 | 5.27 | 4.29 | 0 | 0 |
| 10000 | list | 1 | 100 | 3 | 156.06 | 12.46 | 8.06 | 36.12 | 51.78 | 2.00 | 0 | 0 |
| 10000 | search | 1 | 100 | 3 | 43.98 | 22.87 | 20.19 | 41.46 | 56.61 | 2.00 | 0 | 0 |
| 10000 | mixed | 1 | 100 | 3 | 136.88 | 7.31 | 6.32 | 13.81 | 20.17 | 4.29 | 0 | 0 |
| 10000 | mixed | 1 | 300 | 3 | 316.47 | 3.16 | 2.84 | 5.78 | 7.07 | 4.27 | 0 | 0 |
| 10000 | mixed | 10 | 300 | 3 | 465.01 | 21.65 | 19.62 | 41.59 | 52.47 | 4.27 | 0 | 0 |
| 10000 | mixed | 25 | 300 | 3 | 462.41 | 57.00 | 54.71 | 89.58 | 101.86 | 4.27 | 0 | 0 |
| 10000 | mixed | 50 | 300 | 3 | 543.75 | 87.81 | 86.03 | 123.38 | 142.99 | 4.27 | 0 | 0 |
| 10000 | mixed | 100 | 300 | 3 | 551.63 | 165.85 | 169.68 | 224.45 | 235.52 | 4.27 | 0 | 0 |

## Fresh regression verification

All 106 tests passed on isolated local PostgreSQL, including 83 backend tests, 3 frontend formatting tests, 10 component tests and 10 production-browser tests. Backend type checking and frontend production build passed. The last-seat and competing-cancellation browser tests passed. [Backend](../../../qa/phase7/backend.txt) · [Browser](../../../qa/phase7/browser.txt) · [Component](../../../qa/phase7/component.txt) · [Formatting](../../../qa/phase7/unit.txt)
