# Phase 6 baseline checkpoint

The original run used the unchanged v0.5.0 merge commit cacbf67 and the existing authenticated benchmark harness on native loopback PostgreSQL 18.3. The saved file contains 192 completed trials across 100, 1,000 and 10,000 events, with zero unexpected errors and zero inventory discrepancies.

At 1,000 events, the listing and owner history probes used index scans and took 0.109 ms and 0.052 ms in EXPLAIN ANALYZE. The combined search probe scanned all 1,000 events, removed 966 rows by filter, and took 0.383 ms. It used 14 shared buffer hits. These are single query plan observations on synthetic data. They identify combined search as a candidate for larger-scale profiling.

Reproduce the original harness from the unchanged source commit using a dedicated loopback PG_BENCH_ADMIN_URL and `node benchmarks/phase2.mjs <new-output-file> --phase3`. Preserve the original results separately. A matched optimization comparison needs the same fixture and configuration plus a measured candidate revision. The existing harness does not cover the full workload or dataset matrix requested for Phase 6.

The guarded Neon read-only probe reached a DNS failure for the staging direct endpoint. It produced no complete cloud report. The benchmark guard checked the distinct staging and production configuration before connecting.

This checkpoint cannot establish a Redis benefit. The search plan shows work per query, while a cache decision requires measured repetition, achievable hit rates, database capacity under read-heavy traffic, and an explicit freshness policy for catalog and inventory data.

At 10,000 events the combined search sequential scan removed 9,693 rows, hit 147 shared buffers and took 3.201 ms. The authenticated mixed workload averaged 543.7 requests/s at 50 virtual users and 551.6 at 100. Mean trial p95 rose from 123.4 to 224.5 ms. The original partial artifact is retained alongside the complete original run.
