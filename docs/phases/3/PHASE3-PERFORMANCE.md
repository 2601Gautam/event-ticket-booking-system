# Phase 3 testing and performance baseline

Docker PostgreSQL protected workload campaign measured 192 trials and 25200 requests. There were 0 unexpected failures, 318 expected input rejections and 0 inventory or record discrepancies. Auth and crypto microbenchmarks are reported separately.

## Configuration and reproducibility

- Source commit `9b97d1a6edf72570485db90239e309f7c6725d67`, host AMD Ryzen 7 5800HS with Radeon Graphics, 16 logical CPUs, 15.4 GiB RAM, win32 10.0.26300, Node v24.16.0. Docker 29.8.1, image `sha256:7e32e9833a6fb1c92c32552794cb6ed569d51b445a54907d35fc112ef39684db`, PostgreSQL 18.3 (Debian 18.3-1.pgdg13+1). A pre-existing package metadata edit was present in the working tree and was excluded from these commits.
- Run `pwsh -File benchmarks/run-phase2-docker.ps1 phase3-benchmark-local.json -Phase3`. The runner uses a disposable Docker database and never uses hosted credentials. Pool max is 10. The harness uses seed 20261211, the Phase 2 catalog and workload mixes, 20 warm-up requests per protected case, and three measured trials per case. Each measured trial resets event and booking state.
- The HTTP control uses the retained Phase 2 routing behavior and the same PostgreSQL instance and data shape as Phase 3. The authenticated path adds header processing, JWT verification, and an authoritative actor lookup. Both paths share a Node process with the load driver, so process CPU and RSS include that driver. The historical Phase 2 baseline remains in its original files.
- Protected requests use pre-issued valid tokens. Expected invalid-ticket requests remain in the workload. The historical 5-VU case was outside this Phase 3 matrix. The 100-VU mixed case uses 300 total operations and is preliminary.
- The tables average the per-trial means and percentiles. CPU is percent of one logical core. RSS is the average per-trial peak. Pool busy and waiting are peak observed counts. The raw results retain per-trial SQL command counts, acquisition times, and lock samples. Both successful and rejected requests are included in protected throughput. No authentication rejections are expected on those paths because their tokens were issued before timing.

![Mixed throughput before and after authentication](phase3-mixed.svg)

## Protected sequential HTTP

### 100 events

| Path | Operation | Mean ms | p50 ms | p95 ms | p99 ms | Ops/s | CPU % | RSS MiB | SQL/op | Acquire p95 ms | Busy | Waiting | Expected rejections | Errors |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Phase 2 control | create | 6.300 | 6.161 | 7.627 | 8.222 | 159.0 | 45.1 | 163.2 | 1.00 | 0.055 | 1 | 0 | 0 | 0 |
| Phase 3 | create | 9.889 | 9.110 | 14.805 | 16.308 | 101.3 | 58.3 | 164.5 | 2.00 | 0.063 | 1 | 0 | 0 | 0 |
| Phase 2 control | list | 5.278 | 5.151 | 6.408 | 7.999 | 190.0 | 65.3 | 169.7 | 1.00 | 0.075 | 1 | 0 | 0 | 0 |
| Phase 3 | list | 8.037 | 7.532 | 11.572 | 12.616 | 124.5 | 66.0 | 173.3 | 2.00 | 0.054 | 1 | 0 | 0 | 0 |
| Phase 2 control | retrieve | 3.909 | 3.964 | 4.844 | 5.351 | 258.6 | 73.5 | 164.4 | 1.00 | 0.076 | 1 | 0 | 0 | 0 |
| Phase 3 | retrieve | 6.256 | 5.890 | 8.845 | 10.471 | 160.2 | 63.6 | 169.3 | 2.00 | 0.047 | 1 | 0 | 0 | 0 |
| Phase 2 control | search | 5.088 | 4.687 | 7.463 | 10.753 | 205.3 | 66.7 | 164.2 | 1.00 | 0.098 | 1 | 0 | 0 | 0 |
| Phase 3 | search | 6.536 | 6.146 | 9.269 | 11.502 | 152.9 | 63.8 | 169.1 | 2.00 | 0.050 | 1 | 0 | 0 | 0 |
| Phase 2 control | book | 12.238 | 11.374 | 21.304 | 39.722 | 83.1 | 38.3 | 164.2 | 4.50 | 0.083 | 1 | 0 | 30 | 0 |
| Phase 3 | book | 13.098 | 13.553 | 16.713 | 19.880 | 76.4 | 37.3 | 169.5 | 5.50 | 0.052 | 1 | 0 | 30 | 0 |
| Phase 2 control | cancel | 22.898 | 14.804 | 34.919 | 113.397 | 52.8 | 28.3 | 164.1 | 7.00 | 0.135 | 1 | 0 | 0 | 0 |
| Phase 3 | cancel | 17.580 | 17.098 | 21.712 | 24.756 | 56.9 | 30.9 | 169.3 | 8.00 | 0.052 | 1 | 0 | 0 | 0 |
| Phase 2 control | add | 12.410 | 11.656 | 17.317 | 24.037 | 80.6 | 30.6 | 164.2 | 5.00 | 0.084 | 1 | 0 | 0 | 0 |
| Phase 3 | add | 14.038 | 13.624 | 17.167 | 18.697 | 71.3 | 31.2 | 169.5 | 6.00 | 0.053 | 1 | 0 | 0 | 0 |
| Phase 2 control | history | 6.142 | 5.554 | 8.981 | 14.539 | 163.2 | 74.8 | 170.3 | 1.00 | 0.106 | 1 | 0 | 0 | 0 |
| Phase 3 | history | 6.841 | 6.540 | 8.770 | 10.786 | 146.1 | 72.2 | 175.2 | 2.00 | 0.044 | 1 | 0 | 0 | 0 |
| Phase 2 control | mixed | 17.306 | 14.487 | 43.424 | 70.745 | 59.2 | 35.4 | 166.7 | 3.29 | 0.197 | 1 | 0 | 3 | 0 |
| Phase 3 | mixed | 10.316 | 9.332 | 16.519 | 17.854 | 97.0 | 31.4 | 171.3 | 4.29 | 0.043 | 1 | 0 | 3 | 0 |

### 1000 events

| Path | Operation | Mean ms | p50 ms | p95 ms | p99 ms | Ops/s | CPU % | RSS MiB | SQL/op | Acquire p95 ms | Busy | Waiting | Expected rejections | Errors |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Phase 2 control | create | 5.583 | 5.460 | 7.289 | 8.028 | 179.1 | 37.4 | 171.0 | 1.00 | 0.050 | 1 | 0 | 0 | 0 |
| Phase 3 | create | 7.552 | 7.341 | 9.228 | 10.002 | 132.4 | 41.4 | 171.4 | 2.00 | 0.035 | 1 | 0 | 0 | 0 |
| Phase 2 control | list | 4.541 | 4.342 | 5.883 | 7.494 | 220.3 | 65.2 | 175.9 | 1.00 | 0.068 | 1 | 0 | 0 | 0 |
| Phase 3 | list | 6.970 | 6.790 | 9.039 | 10.132 | 143.5 | 80.6 | 176.2 | 2.00 | 0.037 | 1 | 0 | 0 | 0 |
| Phase 2 control | retrieve | 3.325 | 3.136 | 4.690 | 6.011 | 301.0 | 49.8 | 171.2 | 1.00 | 0.059 | 1 | 0 | 0 | 0 |
| Phase 3 | retrieve | 5.386 | 5.223 | 6.908 | 7.529 | 185.8 | 66.8 | 171.0 | 2.00 | 0.032 | 1 | 0 | 0 | 0 |
| Phase 2 control | search | 4.345 | 4.173 | 6.172 | 7.206 | 230.4 | 55.1 | 171.9 | 1.00 | 0.078 | 1 | 0 | 0 | 0 |
| Phase 3 | search | 6.304 | 6.061 | 7.794 | 10.192 | 158.7 | 51.4 | 173.0 | 2.00 | 0.040 | 1 | 0 | 0 | 0 |
| Phase 2 control | book | 10.523 | 10.985 | 14.405 | 15.990 | 95.0 | 37.6 | 170.9 | 4.50 | 0.073 | 1 | 0 | 30 | 0 |
| Phase 3 | book | 12.607 | 13.036 | 15.651 | 17.210 | 79.3 | 33.0 | 171.9 | 5.50 | 0.045 | 1 | 0 | 30 | 0 |
| Phase 2 control | cancel | 13.800 | 13.405 | 16.720 | 20.527 | 72.5 | 26.2 | 171.4 | 7.00 | 0.089 | 1 | 0 | 0 | 0 |
| Phase 3 | cancel | 15.673 | 15.239 | 18.448 | 22.565 | 63.8 | 28.9 | 172.0 | 8.00 | 0.046 | 1 | 0 | 0 | 0 |
| Phase 2 control | add | 11.386 | 11.122 | 13.736 | 14.633 | 87.8 | 35.7 | 171.6 | 5.00 | 0.063 | 1 | 0 | 0 | 0 |
| Phase 3 | add | 13.382 | 12.845 | 16.307 | 19.700 | 74.7 | 35.4 | 172.2 | 6.00 | 0.046 | 1 | 0 | 0 | 0 |
| Phase 2 control | history | 4.339 | 4.128 | 5.795 | 6.745 | 230.6 | 83.9 | 176.6 | 1.00 | 0.059 | 1 | 0 | 0 | 0 |
| Phase 3 | history | 6.616 | 6.348 | 8.426 | 10.707 | 151.2 | 67.1 | 178.8 | 2.00 | 0.036 | 1 | 0 | 0 | 0 |
| Phase 2 control | mixed | 8.019 | 6.108 | 13.858 | 15.153 | 124.7 | 43.5 | 172.2 | 3.29 | 0.077 | 1 | 0 | 3 | 0 |
| Phase 3 | mixed | 11.317 | 10.472 | 19.304 | 26.736 | 88.6 | 39.4 | 173.8 | 4.29 | 0.048 | 1 | 0 | 3 | 0 |

### 10000 events

| Path | Operation | Mean ms | p50 ms | p95 ms | p99 ms | Ops/s | CPU % | RSS MiB | SQL/op | Acquire p95 ms | Busy | Waiting | Expected rejections | Errors |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Phase 2 control | create | 5.654 | 5.480 | 7.567 | 8.378 | 177.0 | 42.5 | 187.0 | 1.00 | 0.051 | 1 | 0 | 0 | 0 |
| Phase 3 | create | 7.533 | 7.273 | 9.387 | 10.552 | 132.7 | 49.0 | 216.9 | 2.00 | 0.039 | 1 | 0 | 0 | 0 |
| Phase 2 control | list | 4.593 | 4.387 | 5.985 | 7.417 | 217.7 | 90.7 | 198.3 | 1.00 | 0.066 | 1 | 0 | 0 | 0 |
| Phase 3 | list | 6.560 | 6.361 | 8.105 | 10.444 | 152.4 | 69.0 | 219.1 | 2.00 | 0.039 | 1 | 0 | 0 | 0 |
| Phase 2 control | retrieve | 4.888 | 4.699 | 7.080 | 8.241 | 204.6 | 41.6 | 195.6 | 1.00 | 0.058 | 1 | 0 | 0 | 0 |
| Phase 3 | retrieve | 7.178 | 7.014 | 10.042 | 11.122 | 139.3 | 41.9 | 216.9 | 2.00 | 0.036 | 1 | 0 | 0 | 0 |
| Phase 2 control | search | 8.144 | 7.833 | 10.182 | 11.845 | 122.8 | 44.7 | 198.9 | 1.00 | 0.074 | 1 | 0 | 0 | 0 |
| Phase 3 | search | 10.115 | 9.873 | 12.085 | 13.795 | 98.8 | 42.2 | 219.4 | 2.00 | 0.042 | 1 | 0 | 0 | 0 |
| Phase 2 control | book | 10.337 | 10.947 | 13.286 | 15.124 | 96.7 | 34.4 | 199.5 | 4.50 | 0.069 | 1 | 0 | 30 | 0 |
| Phase 3 | book | 12.203 | 12.572 | 15.719 | 17.351 | 82.0 | 35.6 | 216.1 | 5.50 | 0.045 | 1 | 0 | 30 | 0 |
| Phase 2 control | cancel | 13.512 | 13.169 | 16.349 | 17.842 | 74.0 | 27.7 | 200.6 | 7.00 | 0.077 | 1 | 0 | 0 | 0 |
| Phase 3 | cancel | 15.822 | 15.576 | 18.179 | 20.001 | 63.3 | 32.2 | 216.0 | 8.00 | 0.045 | 1 | 0 | 0 | 0 |
| Phase 2 control | add | 11.359 | 10.981 | 13.882 | 16.352 | 88.0 | 30.3 | 202.2 | 5.00 | 0.065 | 1 | 0 | 0 | 0 |
| Phase 3 | add | 12.816 | 12.548 | 15.068 | 16.053 | 78.0 | 31.3 | 217.2 | 6.00 | 0.034 | 1 | 0 | 0 | 0 |
| Phase 2 control | history | 4.273 | 3.988 | 6.012 | 8.441 | 234.1 | 84.2 | 204.4 | 1.00 | 0.056 | 1 | 0 | 0 | 0 |
| Phase 3 | history | 6.428 | 6.212 | 8.077 | 9.675 | 155.5 | 69.8 | 218.5 | 2.00 | 0.033 | 1 | 0 | 0 | 0 |
| Phase 2 control | mixed | 8.938 | 9.241 | 14.326 | 17.451 | 112.1 | 33.7 | 207.9 | 3.29 | 0.064 | 1 | 0 | 3 | 0 |
| Phase 3 | mixed | 10.940 | 11.312 | 16.289 | 18.491 | 91.4 | 39.5 | 221.3 | 4.29 | 0.041 | 1 | 0 | 3 | 0 |

## Mixed HTTP at 10,000 events

| Path | VUs | Mean ms | p50 ms | p95 ms | p99 ms | Ops/s | CPU % | RSS MiB | SQL/op | Acquire p95 ms | Busy | Waiting | Expected rejections | Errors |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Phase 2 control | 1 | 8.596 | 8.935 | 14.121 | 16.288 | 116.3 | 38.1 | 231.7 | 3.27 | 0.063 | 1 | 0 | 12 | 0 |
| Phase 3 | 1 | 10.669 | 11.131 | 16.216 | 18.514 | 93.7 | 41.5 | 231.1 | 4.27 | 0.040 | 1 | 0 | 12 | 0 |
| Phase 2 control | 10 | 26.561 | 21.022 | 46.379 | 50.908 | 371.9 | 106.3 | 232.5 | 3.27 | 0.077 | 10 | 0 | 12 | 0 |
| Phase 3 | 10 | 32.556 | 29.193 | 51.915 | 56.436 | 303.8 | 116.5 | 232.6 | 4.27 | 0.036 | 10 | 0 | 12 | 0 |
| Phase 2 control | 25 | 65.778 | 61.272 | 100.591 | 123.219 | 361.8 | 111.5 | 237.0 | 3.27 | 34.985 | 10 | 15 | 12 | 0 |
| Phase 3 | 25 | 108.596 | 94.438 | 242.551 | 301.458 | 230.1 | 100.9 | 237.3 | 4.27 | 46.061 | 10 | 15 | 12 | 0 |
| Phase 2 control | 50 | 127.969 | 126.584 | 171.514 | 182.869 | 371.2 | 109.4 | 237.8 | 3.27 | 109.858 | 10 | 40 | 12 | 0 |
| Phase 3 | 50 | 159.104 | 159.010 | 203.560 | 219.311 | 297.5 | 112.7 | 238.9 | 4.27 | 90.497 | 10 | 40 | 12 | 0 |
| Phase 2 control | 100 | 239.708 | 251.961 | 333.612 | 349.157 | 369.3 | 113.4 | 247.6 | 3.27 | 253.551 | 10 | 90 | 12 | 0 |
| Phase 3 | 100 | 294.676 | 306.653 | 395.502 | 414.723 | 300.1 | 114.6 | 246.6 | 4.27 | 248.662 | 10 | 90 | 12 | 0 |

The historical Phase 2 mixed baseline recorded 156.0 ops/s at 1 VUs, 516.7 ops/s at 10 VUs, 511.6 ops/s at 25 VUs, 547.7 ops/s at 50 VUs. Use the same-campaign control for comparisons because host and workload execution can vary between runs.

## Authentication-only measurements

Argon2id used 19,456 KiB, two iterations and one lane. Endpoint tests have a fresh application limiter per trial and use distinct accounts with preloaded hashes for login. Burst results keep successful latency separate from throttled responses. Throughput below counts all responses, including explicit rejections.

| Operation | VUs | Mean ms | p50 ms | p95 ms | p99 ms | Successful p95 ms | Ops/s | CPU % | RSS MiB | Expected 429s across trials | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| hash | 1 | 37.494 | 37.359 | 43.941 | 48.311 | 43.934 | 26.7 | 99.2 | 74.7 | 0 | 0 |
| hash | 10 | 128.962 | 129.575 | 162.285 | 169.782 | 162.279 | 74.3 | 382.7 | 128.5 | 0 | 0 |
| hash | 25 | 317.702 | 338.013 | 405.093 | 429.881 | 405.089 | 70.1 | 376.7 | 128.9 | 0 | 0 |
| hash | 50 | 521.499 | 646.817 | 703.764 | 710.267 | 703.759 | 74.4 | 382.1 | 128.5 | 0 | 0 |
| hash | 100 | 653.600 | 646.396 | 1219.225 | 1268.421 | 1219.220 | 78.4 | 390.7 | 128.9 | 0 | 0 |
| password-verify | 1 | 39.897 | 38.736 | 50.028 | 55.557 | 50.016 | 25.1 | 98.7 | 71.8 | 0 | 0 |
| password-verify | 10 | 143.182 | 140.982 | 180.722 | 194.994 | 180.718 | 67.4 | 382.0 | 129.3 | 0 | 0 |
| password-verify | 25 | 329.893 | 353.251 | 410.725 | 431.389 | 410.717 | 66.9 | 385.3 | 129.3 | 0 | 0 |
| password-verify | 50 | 519.719 | 634.790 | 687.964 | 707.692 | 687.959 | 74.6 | 394.0 | 129.4 | 0 | 0 |
| password-verify | 100 | 624.505 | 611.826 | 1180.542 | 1227.494 | 1180.537 | 80.9 | 394.4 | 129.4 | 0 | 0 |
| jwt-sign | 1 | 0.215 | 0.199 | 0.340 | 0.531 | 0.339 | 4551.9 | 172.3 | 72.5 | 0 | 0 |
| jwt-sign | 10 | 1.238 | 1.244 | 2.234 | 2.560 | 2.234 | 7926.8 | 191.5 | 73.3 | 0 | 0 |
| jwt-sign | 25 | 2.636 | 2.755 | 3.799 | 4.126 | 3.798 | 9126.9 | 89.7 | 74.2 | 0 | 0 |
| jwt-sign | 50 | 4.525 | 4.581 | 7.727 | 8.164 | 7.727 | 10782.8 | 101.0 | 74.9 | 0 | 0 |
| jwt-sign | 100 | 6.177 | 6.224 | 6.489 | 6.534 | 6.489 | 13264.3 | 186.3 | 75.4 | 0 | 0 |
| jwt-verify | 1 | 0.210 | 0.195 | 0.312 | 0.450 | 0.311 | 4613.1 | 144.5 | 77.7 | 0 | 0 |
| jwt-verify | 10 | 1.380 | 1.339 | 1.993 | 2.127 | 1.993 | 7136.7 | 148.2 | 78.4 | 0 | 0 |
| jwt-verify | 25 | 2.615 | 2.521 | 3.699 | 3.911 | 3.699 | 9232.4 | 94.4 | 79.0 | 0 | 0 |
| jwt-verify | 50 | 4.331 | 4.304 | 7.427 | 7.882 | 7.426 | 10834.3 | 115.5 | 79.2 | 0 | 0 |
| jwt-verify | 100 | 6.936 | 6.881 | 7.407 | 7.445 | 7.407 | 11427.8 | 58.4 | 79.3 | 0 | 0 |
| actor-query | 1 | 1.803 | 1.720 | 2.459 | 3.020 | 2.458 | 559.4 | 49.1 | 80.0 | 0 | 0 |
| actor-query | 10 | 2.607 | 2.060 | 7.739 | 9.611 | 7.738 | 3866.7 | 174.9 | 82.2 | 0 | 0 |
| actor-query | 25 | 5.448 | 5.706 | 6.482 | 6.727 | 6.481 | 4317.0 | 144.2 | 81.1 | 0 | 0 |
| actor-query | 50 | 8.342 | 9.394 | 10.850 | 11.509 | 10.849 | 4830.3 | 97.5 | 81.1 | 0 | 0 |
| actor-query | 100 | 12.944 | 12.826 | 21.803 | 22.019 | 21.802 | 4419.4 | 92.0 | 81.2 | 0 | 0 |
| authenticate-service | 1 | 1.810 | 1.757 | 2.347 | 2.577 | 2.346 | 553.0 | 14.1 | 81.4 | 0 | 0 |
| authenticate-service | 10 | 3.461 | 3.404 | 4.454 | 5.023 | 4.453 | 2821.5 | 117.8 | 80.8 | 0 | 0 |
| authenticate-service | 25 | 8.605 | 8.814 | 12.393 | 13.688 | 12.393 | 2760.4 | 158.6 | 80.7 | 0 | 0 |
| authenticate-service | 50 | 13.472 | 13.354 | 20.854 | 22.012 | 20.854 | 3282.1 | 84.5 | 80.6 | 0 | 0 |
| authenticate-service | 100 | 24.748 | 25.536 | 33.859 | 34.194 | 33.859 | 2835.5 | 161.7 | 80.4 | 0 | 0 |
| register | 1 | 45.068 | 43.508 | 53.782 | 53.782 | 53.781 | 22.3 | 93.4 | 91.0 | 0 | 0 |
| register | 10 | 121.964 | 133.495 | 177.153 | 177.153 | 177.152 | 55.9 | 322.0 | 125.1 | 0 | 0 |
| register | 25 | 81.848 | 43.678 | 188.323 | 190.434 | 190.433 | 129.8 | 303.1 | 127.7 | 45 | 0 |
| register | 50 | 100.616 | 80.460 | 193.963 | 221.715 | 221.713 | 223.6 | 265.3 | 158.8 | 120 | 0 |
| register | 100 | 168.354 | 151.273 | 262.363 | 302.194 | 303.581 | 328.0 | 288.6 | 197.6 | 270 | 0 |
| login | 1 | 42.221 | 40.937 | 47.971 | 47.971 | 47.970 | 23.8 | 97.5 | 132.2 | 0 | 0 |
| login | 10 | 121.215 | 114.919 | 148.161 | 148.161 | 148.161 | 66.7 | 333.7 | 154.9 | 0 | 0 |
| login | 25 | 88.435 | 37.812 | 194.713 | 195.496 | 195.495 | 126.7 | 292.4 | 164.7 | 45 | 0 |
| login | 50 | 89.984 | 66.908 | 178.926 | 210.480 | 210.479 | 237.1 | 272.2 | 179.9 | 120 | 0 |
| login | 100 | 143.691 | 127.571 | 235.208 | 272.308 | 273.643 | 364.1 | 263.2 | 235.6 | 270 | 0 |

## Read-only cloud probe

The Neon probe checks the staging target before connecting and only executes a read-only transaction containing SELECT 1. It compares reused client connections with new client connections. Fresh-connection time includes TCP, TLS, authentication and the read transaction. It does not establish whether Neon compute was cold. The loopback reference is native local PostgreSQL, separate from the Docker HTTP baseline.

| Transport | Connection mode | Samples | Mean ms | p50 ms | p95 ms | p99 ms |
|---|---|---:|---:|---:|---:|---:|
| Neon staging pooled | reused | 30 | 278.566 | 268.548 | 359.306 | 373.554 |
| Neon staging pooled | fresh | 9 | 870.891 | 856.375 | 947.417 | 947.417 |
| Neon staging direct | reused | 30 | 284.259 | 275.310 | 362.028 | 373.737 |
| Neon staging direct | fresh | 9 | 891.488 | 883.028 | 983.077 | 983.077 |
| Native loopback loopback | reused | 30 | 0.946 | 0.901 | 1.210 | 1.788 |
| Native loopback loopback | fresh | 9 | 56.180 | 45.126 | 154.638 | 154.638 |

## Matched JWT key import optimization

The crypto-only probe preserves the raw-key baseline and repeats the same calls after reusing a single non-extractable HMAC key. The key snapshot also prevents mutation of caller-owned bytes from invalidating previously issued tokens. The HTTP table records the pre-optimization campaign. The crypto result does not establish a whole-API speedup.

| Version | Operation | VUs | Mean ms | p50 ms | p95 ms | p99 ms | Ops/s |
|---|---|---:|---:|---:|---:|---:|---:|
| Raw key | issue | 1 | 0.1957 | 0.1857 | 0.2658 | 0.4629 | 5095 |
| Raw key | issue | 25 | 2.2721 | 2.1447 | 3.3615 | 4.1503 | 11069 |
| Raw key | issue | 100 | 9.6682 | 9.7046 | 12.1092 | 13.0022 | 10319 |
| Raw key | verify | 1 | 0.1408 | 0.1218 | 0.2210 | 0.3330 | 7083 |
| Raw key | verify | 25 | 2.3903 | 2.3657 | 3.4288 | 4.3171 | 10456 |
| Raw key | verify | 100 | 10.3786 | 9.8360 | 15.6819 | 22.3823 | 9649 |
| Reused key | issue | 1 | 0.1432 | 0.1377 | 0.2089 | 0.3278 | 6952 |
| Reused key | issue | 25 | 0.9178 | 0.8336 | 1.5102 | 2.0632 | 27306 |
| Reused key | issue | 100 | 3.4616 | 3.3043 | 4.6409 | 5.5905 | 28822 |
| Reused key | verify | 1 | 0.1049 | 0.0916 | 0.1726 | 0.2308 | 9499 |
| Reused key | verify | 25 | 1.1602 | 1.1256 | 1.5846 | 2.3625 | 21550 |
| Reused key | verify | 100 | 4.6713 | 4.6511 | 6.4971 | 8.1172 | 21382 |

## Bottlenecks and limits

- Argon2id hashing and verification are intentionally expensive and queue under bursts. The request and account limits cap this work rather than reducing hash cost.
- Protected reads add one authoritative role lookup on the successful path. Actor lookup pressure and the 10-connection pool affect tail latency at high concurrency. The role is deliberately read on each request so demotion takes effect immediately.
- These are short loopback campaigns with synthetic data and one actor. They do not establish production capacity. Cloud timings are network probes and exclude HTTP and password hashing.

## Release benchmark reproduction

The Docker rerun reproduced 192 protected and control trials and 25,200 requests, with 318 expected input rejections, zero unexpected failures, and zero inventory discrepancies. The 120 authentication trials reproduced 870 expected rate-limit responses. Dataset seed, workload matrix, resource sampling and PostgreSQL image matched the baseline. The rerun included the reused JWT key and preceded the runtime factory wiring refactor, which was covered by the final regression suite. At 50 VUs, the rerun measured 392.5 control ops/s and 327.3 authenticated ops/s. Separate campaigns vary, so the original baseline remains the reference.
