# Phase 2 coverage report

Node.js 24.16.0 V8 coverage with the PostgreSQL integration suites enabled.

Tested code commit: 613dc08.

Run with the dedicated PostgreSQL test URL set.

    node --test --experimental-test-coverage

The report includes runtime TypeScript modules and compatibility entry points. It does not measure SQL constraints or stored procedures. Restart child processes may terminate before emitting V8 coverage.

```text
ℹ start of coverage report
ℹ -----------------------------------------------------------------------------
ℹ file                         | line % | branch % | funcs % | uncovered lines
ℹ -----------------------------------------------------------------------------
ℹ bookings.ts                  | 100.00 |   100.00 |  100.00 | 
ℹ events.ts                    | 100.00 |   100.00 |  100.00 | 
ℹ memory-store.ts              | 100.00 |   100.00 |  100.00 | 
ℹ src                          |        |          |         | 
ℹ  bookings                    |        |          |         | 
ℹ   booking-service.ts         | 100.00 |   100.00 |  100.00 | 
ℹ   booking.ts                 | 100.00 |   100.00 |  100.00 | 
ℹ   transactional-bookings.ts  | 100.00 |    90.00 |  100.00 | 
ℹ  events                      |        |          |         | 
ℹ   event-service.ts           | 100.00 |   100.00 |  100.00 | 
ℹ   event.ts                   | 100.00 |   100.00 |  100.00 | 
ℹ   transactional-events.ts    | 100.00 |   100.00 |  100.00 | 
ℹ  http                        |        |          |         | 
ℹ   app.ts                     | 100.00 |   100.00 |  100.00 | 
ℹ   http-error.ts              |  98.11 |    75.00 |  100.00 | 43
ℹ   lifecycle.ts               | 100.00 |    93.75 |  100.00 | 
ℹ   local-api.ts               | 100.00 |   100.00 |  100.00 | 
ℹ   validation.ts              | 100.00 |    87.50 |  100.00 | 
ℹ  index.ts                    | 100.00 |   100.00 |  100.00 | 
ℹ  infrastructure              |        |          |         | 
ℹ   memory-store.ts            | 100.00 |    95.00 |  100.00 | 
ℹ   postgres                   |        |          |         | 
ℹ    migrate.ts                | 100.00 |   100.00 |  100.00 | 
ℹ    pool.ts                   | 100.00 |    90.91 |  100.00 | 
ℹ    postgres-store.ts         | 100.00 |    91.89 |  100.00 | 
ℹ    transaction.ts            |  90.48 |    66.67 |  100.00 | 15-16
ℹ  shared                      |        |          |         | 
ℹ   engine-error.ts            | 100.00 |   100.00 |  100.00 | 
ℹ tests                        |        |          |         | 
ℹ  contracts                   |        |          |         | 
ℹ   repository.mjs             | 100.00 |   100.00 |  100.00 | 
ℹ  postgres                    |        |          |         | 
ℹ   api-fixture.mjs            | 100.00 |   100.00 |  100.00 | 
ℹ   database.mjs               | 100.00 |   100.00 |  100.00 | 
ℹ -----------------------------------------------------------------------------
ℹ all files                    |  99.73 |    93.32 |  100.00 | 
ℹ -----------------------------------------------------------------------------
ℹ end of coverage report
```
