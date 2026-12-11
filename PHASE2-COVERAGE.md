# Phase 2 coverage report

Measured with Node 24.16.0 and Docker PostgreSQL 18.3.

Tested source commit d233df8.

Run with a dedicated local test URL set.

    node --test --experimental-test-coverage --test-concurrency=4

Coverage describes instrumented JavaScript and TypeScript. It does not measure SQL or restart child processes.

```text
ℹ start of coverage report
ℹ -----------------------------------------------------------------------------
ℹ file                         | line % | branch % | funcs % | uncovered lines
ℹ -----------------------------------------------------------------------------
ℹ bookings.ts                  | 100.00 |   100.00 |  100.00 |
ℹ events.ts                    | 100.00 |   100.00 |  100.00 |
ℹ memory-store.ts              | 100.00 |   100.00 |  100.00 |
ℹ prisma.config.ts             |  92.86 |    66.67 |  100.00 | 14
ℹ src                          |        |          |         |
ℹ  bookings                    |        |          |         |
ℹ   booking-service.ts         | 100.00 |   100.00 |  100.00 |
ℹ   booking.ts                 | 100.00 |   100.00 |  100.00 |
ℹ   transactional-bookings.ts  | 100.00 |    90.48 |  100.00 |
ℹ  events                      |        |          |         |
ℹ   event-service.ts           | 100.00 |   100.00 |  100.00 |
ℹ   event.ts                   | 100.00 |   100.00 |  100.00 |
ℹ   transactional-events.ts    | 100.00 |   100.00 |  100.00 |
ℹ  http                        |        |          |         |
ℹ   app.ts                     | 100.00 |   100.00 |  100.00 |
ℹ   http-error.ts              | 100.00 |    87.50 |  100.00 |
ℹ   lifecycle.ts               | 100.00 |    93.75 |  100.00 |
ℹ   local-api.ts               | 100.00 |   100.00 |  100.00 |
ℹ   validation.ts              | 100.00 |    89.16 |  100.00 |
ℹ  index.ts                    | 100.00 |   100.00 |  100.00 |
ℹ  infrastructure              |        |          |         |
ℹ   memory-store.ts            | 100.00 |    95.00 |  100.00 |
ℹ   postgres                   |        |          |         |
ℹ    database-target.ts        | 100.00 |   100.00 |  100.00 |
ℹ    pool.ts                   |  94.29 |    95.00 |  100.00 | 32-33
ℹ    postgres-store.ts         | 100.00 |    93.51 |  100.00 |
ℹ    transaction.ts            | 100.00 |    90.91 |  100.00 |
ℹ  shared                      |        |          |         |
ℹ   engine-error.ts            | 100.00 |   100.00 |  100.00 |
ℹ tests                        |        |          |         |
ℹ  contracts                   |        |          |         |
ℹ   repository.mjs             | 100.00 |   100.00 |  100.00 |
ℹ  postgres                    |        |          |         |
ℹ   api-fixture.mjs            | 100.00 |   100.00 |  100.00 |
ℹ   database.mjs               |  95.35 |    80.00 |  100.00 | 38-39
ℹ -----------------------------------------------------------------------------
ℹ all files                    |  99.58 |    94.48 |  100.00 |
ℹ -----------------------------------------------------------------------------
ℹ end of coverage report
```
