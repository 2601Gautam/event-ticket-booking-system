# Phase 3 V8 coverage

Final Docker regression run with PostgreSQL suites enabled. SQL and separate restart subprocesses are outside this measurement.

```text
ℹ start of coverage report
ℹ -----------------------------------------------------------------------------
ℹ file                         | line % | branch % | funcs % | uncovered lines
ℹ -----------------------------------------------------------------------------
ℹ benchmarks                   |        |          |         |
ℹ  phase2-api.ts               | 100.00 |   100.00 |  100.00 |
ℹ bookings.ts                  | 100.00 |   100.00 |  100.00 |
ℹ events.ts                    | 100.00 |   100.00 |  100.00 |
ℹ memory-store.ts              | 100.00 |   100.00 |  100.00 |
ℹ prisma.config.ts             |  85.71 |    66.67 |  100.00 | 13-14
ℹ src                          |        |          |         |
ℹ  auth                        |        |          |         |
ℹ   access-tokens.ts           | 100.00 |    80.00 |  100.00 |
ℹ   authentication.ts          | 100.00 |    90.91 |  100.00 |
ℹ   passwords.ts               | 100.00 |   100.00 |  100.00 |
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
ℹ   auth-routes.ts             | 100.00 |   100.00 |  100.00 |
ℹ   authenticated-api.ts       | 100.00 |   100.00 |  100.00 |
ℹ   authorize.ts               | 100.00 |    92.31 |  100.00 |
ℹ   http-error.ts              | 100.00 |    80.00 |  100.00 |
ℹ   lifecycle.ts               |  93.75 |    86.96 |  100.00 | 18-19
ℹ   security.ts                | 100.00 |    95.00 |  100.00 |
ℹ   validation.ts              | 100.00 |    89.02 |  100.00 |
ℹ  index.ts                    | 100.00 |   100.00 |  100.00 |
ℹ  infrastructure              |        |          |         |
ℹ   memory-store.ts            | 100.00 |    95.00 |  100.00 |
ℹ   postgres                   |        |          |         |
ℹ    accounts.ts               | 100.00 |   100.00 |  100.00 |
ℹ    database-target.ts        | 100.00 |   100.00 |  100.00 |
ℹ    pool.ts                   |  94.29 |    95.00 |  100.00 | 32-33
ℹ    postgres-store.ts         | 100.00 |    93.51 |  100.00 |
ℹ    provision-admin.ts        | 100.00 |    50.00 |  100.00 |
ℹ    staging-target.ts         | 100.00 |    94.12 |  100.00 |
ℹ    transaction.ts            | 100.00 |    90.91 |  100.00 |
ℹ  shared                      |        |          |         |
ℹ   engine-error.ts            | 100.00 |   100.00 |  100.00 |
ℹ tests                        |        |          |         |
ℹ  contracts                   |        |          |         |
ℹ   repository.mjs             | 100.00 |   100.00 |  100.00 |
ℹ  postgres                    |        |          |         |
ℹ   api-fixture.mjs            | 100.00 |   100.00 |  100.00 |
ℹ   authenticated-fixture.mjs  | 100.00 |   100.00 |  100.00 |
ℹ   database.mjs               |  95.35 |    80.00 |  100.00 | 38-39
ℹ -----------------------------------------------------------------------------
ℹ all files                    |  99.51 |    93.48 |  100.00 |
ℹ -----------------------------------------------------------------------------
ℹ end of coverage report
```
