# Phase 2 performance baseline

Measured 258 runs and 28,800 operations on Docker PostgreSQL. Expected input rejections totaled 357. Unexpected errors totaled 0. Inventory and record discrepancies totaled 0.

## Reproduction and environment

- Source commit `1805b921fec37952ec79bf84142bcbedbad1bf7f`. Clean working tree at benchmark startup yes.
- win32 10.0.26300, AMD Ryzen 7 5800HS with Radeon Graphics, 16 logical CPUs, 15.4 GiB host RAM. Node v24.16.0, V8 13.6.233.17-node.49.
- Docker postgres:18.3, image `sha256:7e32e9833a6fb1c92c32552794cb6ed569d51b445a54907d35fc112ef39684db`, Docker 29.8.1, VM 16 CPUs and 7.5 GiB RAM. PostgreSQL settings `{"postgres":"18.3 (Debian 18.3-1.pgdg13+1)","shared_buffers":"128MB","max_connections":"100","track_io_timing":"on","fsync":"on","synchronous_commit":"on"}`.
- Run from the repository root with PowerShell 7, Node 24, dependencies installed with `npm ci`, and Docker running. Use `pwsh -File benchmarks/run-phase2-docker.ps1`. The wrapper binds an ephemeral loopback port and provisions a disposable local database, leaving production credentials unused.
- Seed 20261211. Each case has a separate 20-operation warm-up and three measured runs. Catalogs contain 100, 1,000, or 10,000 events and one preloaded confirmed booking per starting event. PostgreSQL truncates bookings and events and reseeds outside timed intervals. The memory path constructs a fresh store. The 100,000-event tier was omitted to keep repeated resets practical.
- Each sequential case uses 100 operations. Mixed HTTP load at 10,000 events uses 300 closed-loop operations at each VU count. The mix rotates list, search, book, cancel, seat addition and history. Every eleventh candidate index in the booking operation requests zero tickets, an expected validation rejection. VUs share one actor, consistent with Phase 2 local identity.
- Retrieval uses a one-row paginated list, the supported read route. There is no dedicated event-by-ID GET. Listing and history read the first page. Search combines literal text, category, date and price predicates. Phase 1 memory reads materialize lists before taking the same page-sized slice. Memory catalog ordering follows insertion order, while SQL orders by timestamp and UUID. Both query the same seeded records.
- The historical Phase 1 matrix included full collections, 100 to 10,000 operations, and a different mixed workload. Its original and indexed runs each covered 189 cases, with mean creation latency of 0.82124 ms and 0.00198 ms respectively at 10,000 starting events and 10,000 creations. The memory column below is a fresh run of the retained Phase 1 engine in this harness. Compare the columns below at the same workload and size.
- Latencies are milliseconds. Tables average per-run statistics, including nearest-rank percentiles. Throughput includes expected rejections. CPU is process user plus system time as a percentage of one logical core. RSS is the mean sampled process peak. The HTTP server and load driver share a Node process, so HTTP CPU and memory include client overhead. Loopback HTTP includes request parsing, serialization and transport.
- Inventory verification outside timing compares per-event seats, event counts, booking counts, and cancelled IDs against the completed operations. SQL command counts include transaction control. SQL timing is driver-observed round-trip time. Transaction time spans BEGIN through COMMIT or ROLLBACK. Pool acquisition includes waiting and connection setup when applicable.

## A. Application-layer results

The memory and PostgreSQL columns exclude HTTP. See the raw data for individual trials.

![Application mean latency, logarithmic scale](phase2-application.svg)

### 100 starting events

| Path | Operation | Mean | p50 | p95 | p99 | Ops/s | CPU % | RSS MiB | Expected rejection % | Unexpected % |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| memory | create | 0.0032 | 0.0026 | 0.0041 | 0.0178 | 272852 | 0.0 | 72.0 | 0.0 | 0.0 |
| postgres | create | 3.0614 | 3.0026 | 4.1342 | 4.7956 | 333 | 12.0 | 73.4 | 0.0 | 0.0 |
| memory | list | 0.0044 | 0.0032 | 0.0057 | 0.0330 | 213593 | 0.0 | 72.1 | 0.0 | 0.0 |
| postgres | list | 1.6677 | 1.6035 | 2.2034 | 2.4587 | 601 | 90.1 | 75.4 | 0.0 | 0.0 |
| memory | retrieve | 0.0041 | 0.0034 | 0.0049 | 0.0175 | 223091 | 889.0 | 72.0 | 0.0 | 0.0 |
| postgres | retrieve | 1.3544 | 1.2967 | 1.9602 | 2.2953 | 796 | 32.6 | 75.7 | 0.0 | 0.0 |
| memory | search | 0.0115 | 0.0102 | 0.0156 | 0.0433 | 83712 | 0.0 | 72.2 | 0.0 | 0.0 |
| postgres | search | 1.1515 | 1.0729 | 1.6666 | 2.0374 | 867 | 49.7 | 75.7 | 0.0 | 0.0 |
| memory | book | 0.0066 | 0.0040 | 0.0152 | 0.0416 | 144350 | 0.0 | 72.2 | 10.0 | 0.0 |
| postgres | book | 7.3412 | 6.9016 | 11.4984 | 12.9313 | 139 | 20.9 | 76.0 | 10.0 | 0.0 |
| memory | cancel | 0.0036 | 0.0027 | 0.0046 | 0.0201 | 251848 | 0.0 | 72.2 | 0.0 | 0.0 |
| postgres | cancel | 8.7846 | 8.1788 | 12.2685 | 16.0510 | 114 | 21.2 | 80.1 | 0.0 | 0.0 |
| memory | add | 0.0084 | 0.0067 | 0.0123 | 0.0364 | 117621 | 0.0 | 72.3 | 0.0 | 0.0 |
| postgres | add | 8.0502 | 7.4901 | 12.6674 | 13.9815 | 127 | 23.1 | 82.6 | 0.0 | 0.0 |
| memory | history | 0.0033 | 0.0028 | 0.0040 | 0.0133 | 280366 | 0.0 | 72.4 | 0.0 | 0.0 |
| postgres | history | 1.7063 | 1.6256 | 2.4514 | 2.8683 | 587 | 27.7 | 83.5 | 0.0 | 0.0 |
| memory | mixed | 0.0080 | 0.0043 | 0.0211 | 0.0317 | 118663 | 0.0 | 72.4 | 1.0 | 0.0 |
| postgres | mixed | 4.8515 | 3.3203 | 9.8401 | 11.6360 | 207 | 23.4 | 83.1 | 1.0 | 0.0 |

### 1,000 starting events

| Path | Operation | Mean | p50 | p95 | p99 | Ops/s | CPU % | RSS MiB | Expected rejection % | Unexpected % |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| memory | create | 0.0068 | 0.0045 | 0.0092 | 0.0730 | 137605 | 0.0 | 117.8 | 0.0 | 0.0 |
| postgres | create | 2.5353 | 2.4839 | 3.2057 | 3.4391 | 395 | 20.4 | 118.2 | 0.0 | 0.0 |
| memory | list | 0.0232 | 0.0185 | 0.0418 | 0.0856 | 42930 | 0.0 | 118.1 | 0.0 | 0.0 |
| postgres | list | 1.9988 | 1.9043 | 2.8586 | 3.1711 | 510 | 39.9 | 119.2 | 0.0 | 0.0 |
| memory | retrieve | 0.0213 | 0.0171 | 0.0382 | 0.0672 | 46228 | 0.0 | 118.2 | 0.0 | 0.0 |
| postgres | retrieve | 1.2678 | 1.1496 | 2.0351 | 2.3648 | 790 | 24.8 | 118.5 | 0.0 | 0.0 |
| memory | search | 0.1110 | 0.0989 | 0.2021 | 0.2681 | 9207 | 38.0 | 118.4 | 0.0 | 0.0 |
| postgres | search | 1.7852 | 1.6756 | 2.5030 | 3.3076 | 566 | 38.9 | 119.0 | 0.0 | 0.0 |
| memory | book | 0.0065 | 0.0038 | 0.0168 | 0.0491 | 150623 | 0.0 | 118.5 | 10.0 | 0.0 |
| postgres | book | 6.9690 | 6.8246 | 10.2855 | 11.4490 | 145 | 19.9 | 118.9 | 10.0 | 0.0 |
| memory | cancel | 0.0042 | 0.0036 | 0.0048 | 0.0186 | 231349 | 0.0 | 118.5 | 0.0 | 0.0 |
| postgres | cancel | 8.1513 | 7.6395 | 10.8633 | 12.1376 | 126 | 16.3 | 118.6 | 0.0 | 0.0 |
| memory | add | 0.0305 | 0.0318 | 0.0490 | 0.0763 | 35393 | 275.5 | 118.5 | 0.0 | 0.0 |
| postgres | add | 6.3039 | 5.9490 | 8.2747 | 10.4918 | 160 | 17.7 | 118.9 | 0.0 | 0.0 |
| memory | history | 0.0243 | 0.0208 | 0.0388 | 0.0622 | 42830 | 0.0 | 118.5 | 0.0 | 0.0 |
| postgres | history | 1.9292 | 1.8497 | 2.7882 | 3.0959 | 525 | 34.9 | 120.9 | 0.0 | 0.0 |
| memory | mixed | 0.0422 | 0.0228 | 0.1281 | 0.2209 | 23907 | 280.7 | 118.5 | 1.0 | 0.0 |
| postgres | mixed | 4.7392 | 3.2028 | 9.0785 | 10.2570 | 216 | 17.4 | 119.2 | 1.0 | 0.0 |

### 10,000 starting events

| Path | Operation | Mean | p50 | p95 | p99 | Ops/s | CPU % | RSS MiB | Expected rejection % | Unexpected % |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| memory | create | 0.0061 | 0.0050 | 0.0086 | 0.0158 | 169078 | 0.0 | 130.8 | 0.0 | 0.0 |
| postgres | create | 2.1214 | 2.0948 | 2.5456 | 2.8970 | 471 | 9.8 | 200.7 | 0.0 | 0.0 |
| memory | list | 0.2112 | 0.1526 | 0.2269 | 0.9500 | 4745 | 98.7 | 136.7 | 0.0 | 0.0 |
| postgres | list | 2.4833 | 2.4038 | 3.6797 | 4.1211 | 428 | 27.6 | 201.9 | 0.0 | 0.0 |
| memory | retrieve | 0.2475 | 0.1692 | 0.3388 | 0.5827 | 4081 | 81.1 | 157.6 | 0.0 | 0.0 |
| postgres | retrieve | 5.6393 | 4.9564 | 10.7337 | 13.1579 | 242 | 6.8 | 201.1 | 0.0 | 0.0 |
| memory | search | 0.7544 | 0.6908 | 1.1110 | 2.7050 | 1325 | 97.0 | 193.6 | 0.0 | 0.0 |
| postgres | search | 5.3349 | 5.0309 | 7.3458 | 8.4566 | 188 | 14.4 | 202.2 | 0.0 | 0.0 |
| memory | book | 0.0065 | 0.0036 | 0.0176 | 0.0321 | 141266 | 0.0 | 196.8 | 10.0 | 0.0 |
| postgres | book | 7.3323 | 6.9299 | 10.8611 | 12.9304 | 137 | 20.3 | 202.8 | 10.0 | 0.0 |
| memory | cancel | 0.0041 | 0.0032 | 0.0048 | 0.0191 | 230681 | 0.0 | 194.2 | 0.0 | 0.0 |
| postgres | cancel | 7.9586 | 7.2959 | 11.0461 | 12.0356 | 127 | 20.8 | 202.1 | 0.0 | 0.0 |
| memory | add | 0.2132 | 0.1780 | 0.2517 | 0.8771 | 4696 | 120.5 | 194.5 | 0.0 | 0.0 |
| postgres | add | 6.6388 | 6.3338 | 8.6445 | 9.7345 | 151 | 13.4 | 203.2 | 0.0 | 0.0 |
| memory | history | 0.1877 | 0.1682 | 0.2807 | 0.4013 | 5310 | 81.4 | 197.1 | 0.0 | 0.0 |
| postgres | history | 2.1977 | 2.1095 | 3.2118 | 3.6939 | 482 | 41.0 | 203.6 | 0.0 | 0.0 |
| memory | mixed | 0.3182 | 0.1883 | 0.8670 | 1.1569 | 3159 | 114.9 | 200.7 | 1.0 | 0.0 |
| postgres | mixed | 4.9210 | 5.3259 | 8.3633 | 10.2867 | 204 | 26.0 | 202.0 | 1.0 | 0.0 |

## B. REST API results

![HTTP mixed-load throughput](phase2-http-load.svg)

### 100 starting events

| Path | Operation | Mean | p50 | p95 | p99 | Ops/s | CPU % | RSS MiB | Expected rejection % | Unexpected % |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| http | create | 4.8905 | 4.8377 | 5.9917 | 6.7513 | 208 | 38.5 | 91.7 | 0.0 | 0.0 |
| http | list | 3.8240 | 3.7536 | 5.1555 | 5.6305 | 265 | 73.7 | 102.3 | 0.0 | 0.0 |
| http | retrieve | 2.0203 | 1.8248 | 2.9482 | 3.3404 | 496 | 56.4 | 106.1 | 0.0 | 0.0 |
| http | search | 2.1319 | 2.0187 | 2.8976 | 3.2384 | 469 | 68.4 | 106.3 | 0.0 | 0.0 |
| http | book | 7.6897 | 7.4130 | 11.8237 | 13.4510 | 131 | 33.1 | 106.4 | 10.0 | 0.0 |
| http | cancel | 10.2401 | 9.3562 | 13.8843 | 15.2534 | 98 | 36.4 | 106.8 | 0.0 | 0.0 |
| http | add | 8.3966 | 7.5319 | 11.5017 | 13.1115 | 120 | 34.0 | 106.8 | 0.0 | 0.0 |
| http | history | 3.9380 | 3.8513 | 5.3917 | 6.1607 | 261 | 78.4 | 111.2 | 0.0 | 0.0 |
| http | mixed | 6.2219 | 6.2227 | 12.1179 | 14.4548 | 163 | 33.1 | 116.9 | 1.0 | 0.0 |

### 1,000 starting events

| Path | Operation | Mean | p50 | p95 | p99 | Ops/s | CPU % | RSS MiB | Expected rejection % | Unexpected % |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| http | create | 4.7642 | 4.3658 | 6.3435 | 6.9582 | 213 | 42.4 | 119.1 | 0.0 | 0.0 |
| http | list | 4.6920 | 4.7236 | 5.7853 | 6.5641 | 220 | 65.7 | 132.6 | 0.0 | 0.0 |
| http | retrieve | 2.7459 | 2.6559 | 3.8714 | 4.4394 | 379 | 48.5 | 127.3 | 0.0 | 0.0 |
| http | search | 4.4869 | 4.6147 | 6.0439 | 6.6371 | 230 | 47.8 | 129.5 | 0.0 | 0.0 |
| http | book | 7.7042 | 7.7455 | 11.1486 | 12.4719 | 132 | 35.2 | 128.7 | 10.0 | 0.0 |
| http | cancel | 9.8669 | 8.8999 | 13.8293 | 16.5099 | 102 | 32.3 | 128.9 | 0.0 | 0.0 |
| http | add | 8.9134 | 8.0921 | 12.6848 | 13.2915 | 113 | 38.2 | 129.0 | 0.0 | 0.0 |
| http | history | 3.6921 | 3.4774 | 5.4441 | 6.2558 | 273 | 87.2 | 136.5 | 0.0 | 0.0 |
| http | mixed | 5.8708 | 5.5291 | 11.2138 | 13.1416 | 172 | 50.0 | 129.6 | 1.0 | 0.0 |

### 10,000 starting events

| Path | Operation | Mean | p50 | p95 | p99 | Ops/s | CPU % | RSS MiB | Expected rejection % | Unexpected % |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| http | create | 4.5030 | 4.2511 | 6.2704 | 6.8008 | 225 | 41.5 | 203.3 | 0.0 | 0.0 |
| http | list | 3.5719 | 3.3444 | 5.3637 | 6.7569 | 281 | 72.9 | 206.9 | 0.0 | 0.0 |
| http | retrieve | 4.7289 | 4.7897 | 6.9007 | 7.4890 | 214 | 42.8 | 203.6 | 0.0 | 0.0 |
| http | search | 6.7287 | 6.4093 | 8.7412 | 9.7664 | 149 | 55.0 | 206.6 | 0.0 | 0.0 |
| http | book | 6.1326 | 6.5129 | 7.7144 | 8.3430 | 163 | 45.1 | 204.0 | 10.0 | 0.0 |
| http | cancel | 8.6394 | 8.2541 | 11.3364 | 13.6980 | 116 | 30.1 | 204.8 | 0.0 | 0.0 |
| http | add | 8.9149 | 8.5026 | 12.6035 | 14.4295 | 113 | 36.9 | 204.3 | 0.0 | 0.0 |
| http | history | 3.6368 | 3.4597 | 4.8850 | 5.8901 | 283 | 86.1 | 206.6 | 0.0 | 0.0 |
| http | mixed | 7.8494 | 7.8728 | 13.3980 | 14.8994 | 127 | 37.8 | 206.4 | 1.0 | 0.0 |

### Preliminary mixed HTTP load at 10,000 events

| VUs | Mean | p50 | p95 | p99 | Ops/s | CPU % | RSS MiB | Expected rejection % | Unexpected % | Pool busy peak | Pool waiting peak | Observed lock waiters peak |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 6.459 | 6.552 | 11.412 | 16.705 | 156 | 42.8 | 210.0 | 1.3 | 0.0 | 1 | 0 | 0 |
| 5 | 9.689 | 8.783 | 17.030 | 18.592 | 513 | 108.7 | 216.1 | 1.3 | 0.0 | 5 | 0 | 0 |
| 10 | 19.135 | 14.548 | 33.131 | 36.786 | 517 | 114.9 | 219.1 | 1.3 | 0.0 | 10 | 0 | 0 |
| 25 | 47.662 | 42.364 | 72.711 | 79.128 | 512 | 104.8 | 220.0 | 1.3 | 0.0 | 10 | 15 | 0 |
| 50 | 86.318 | 86.356 | 114.318 | 122.677 | 548 | 110.8 | 221.7 | 1.3 | 0.0 | 10 | 40 | 0 |

Lock waits were sampled every 100 ms with a separate connection during multi-VU cases. Zero observed waiters can miss short waits. These short local runs do not establish production readiness.

## C. Database results

| Path at 10,000 events, 1 VU | Workload | Commands/op | Mean SQL round trip ms | Mean transaction ms | Mean acquisition ms | Peak busy | SQL round trips ≥10 ms |
|---|---|---:|---:|---:|---:|---:|---:|
| postgres | create | 1.00 | 2.059 | — | 0.011 | 1 | 0 |
| postgres | list | 1.00 | 2.346 | — | 0.019 | 1 | 0 |
| postgres | retrieve | 1.00 | 5.490 | — | 0.024 | 1 | 34 |
| postgres | search | 1.00 | 5.200 | — | 0.019 | 1 | 0 |
| postgres | book | 4.80 | 1.495 | 7.254 | 0.023 | 1 | 1 |
| postgres | cancel | 7.00 | 1.118 | 7.893 | 0.018 | 1 | 0 |
| postgres | add | 5.00 | 1.302 | 6.574 | 0.019 | 1 | 0 |
| postgres | history | 1.00 | 2.087 | — | 0.016 | 1 | 0 |
| postgres | mixed | 3.32 | 1.447 | 6.841 | 0.016 | 1 | 0 |
| http | create | 1.00 | 2.918 | — | 0.022 | 1 | 0 |
| http | list | 1.00 | 2.020 | — | 0.030 | 1 | 0 |
| http | retrieve | 1.00 | 3.374 | — | 0.034 | 1 | 0 |
| http | search | 1.00 | 4.899 | — | 0.040 | 1 | 0 |
| http | book | 4.50 | 1.064 | 5.357 | 0.025 | 1 | 0 |
| http | cancel | 7.00 | 1.060 | 7.471 | 0.036 | 1 | 0 |
| http | add | 5.00 | 1.410 | 7.115 | 0.035 | 1 | 0 |
| http | history | 1.00 | 1.984 | — | 0.033 | 1 | 0 |
| http | mixed | 3.29 | 1.791 | 8.567 | 0.040 | 1 | 0 |

Docker sampled the database container 71 times during the campaign, including reseeds and warm-ups. Peak sampled CPU was 77.5%. Memory at the highest reported memory percentage was 153.7MiB / 7.461GiB. These are campaign-level container readings, which include PostgreSQL and its container memory accounting. They cannot be attributed to individual short operations.

Cumulative database counters include setup, measured operations and verification reads.

    {"xact_commit":"22809","xact_rollback":"105","blks_read":"1655","blks_hit":"26466340","temp_files":"0","temp_bytes":"0","deadlocks":"0","blk_read_time":19.401,"blk_write_time":633.865}

| Catalog size | Read plan | Root node | Server execution ms | Shared hits | Shared reads |
|---:|---|---|---:|---:|---:|
| 100 | list | Limit | 0.104 | 2 | 0 |
| 100 | search | Limit | 0.097 | 2 | 0 |
| 100 | history | Limit | 0.083 | 2 | 0 |
| 100 | confirmed | Aggregate | 0.035 | 2 | 0 |
| 1000 | list | Limit | 0.069 | 45 | 0 |
| 1000 | search | Limit | 0.293 | 14 | 0 |
| 1000 | history | Limit | 0.043 | 9 | 0 |
| 1000 | confirmed | Aggregate | 0.062 | 3 | 0 |
| 10000 | list | Limit | 0.104 | 45 | 0 |
| 10000 | search | Limit | 2.488 | 147 | 0 |
| 10000 | history | Limit | 0.046 | 20 | 0 |
| 10000 | confirmed | Aggregate | 0.027 | 3 | 0 |

## Interpretation

- At 10,000 events, mean PostgreSQL booking and cancellation latency was 7.332 ms and 7.959 ms. Their command counts include row reads, writes and transaction control. Cancellation requires the booking reference and a second booking read under locks to preserve event-first locking order.
- At the same size, mean SQL-backed list, filtered search and one-row offset retrieval were 2.483 ms, 5.335 ms and 5.639 ms. Literal substring filters can inspect many candidates. An offset request still makes PostgreSQL walk preceding rows even when sending one result.
- From 5 to 50 VUs, mixed throughput moved from 513 to 548 ops/s while p95 rose from 17.030 to 114.318 ms. The 10-connection pool reached its cap and its waiting queue peaked at 40. The queue and flattening throughput identify a bottleneck under this mix. They do not establish that a larger pool would improve throughput.
- Persistence adds connection checkout, PostgreSQL round trips, transaction durability and locking. HTTP adds transport and JSON work on top. The in-memory engine avoids those costs and loses inventory and history on process exit.
- Server plans and client-observed times measure different boundaries. The slow-query threshold includes client scheduling and transport. Independent runs can also produce a lower HTTP number for some operations. Invalid HTTP requests stop at validation, while direct invalid purchases reach an application transaction. Treat apparent reversals as observed measurements, rather than as evidence that adding HTTP makes successful database work faster. A dedicated serialization microbenchmark would be required to isolate JSON costs.
- A native PostgreSQL smoke run exposed incomplete query instrumentation for already-open connections. The harness was corrected before the Docker baseline. The smoke run is excluded from the comparison. No application optimization was applied in this campaign. Pagination, locking, pool size, and indexes were held constant. Cloud measurements and contention optimization remain separate.
