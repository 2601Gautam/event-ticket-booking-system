# PostgreSQL environments

| Environment | Application | Migrations | Tests and benchmarks |
|---|---|---|---|
| Docker development | `DATABASE_URL` on port 5433 | `DIRECT_URL` targets the same database | Separate disposable PostgreSQL on port 5434 |
| Neon production database | Pooled `DATABASE_URL` | Unpooled `DIRECT_URL` in the release job | No test or benchmark credentials |

## Local setup

1. Run `npm ci` and copy `.env.example` to `.env`. Set separate development and workload passwords and URL-encode them in the connection URLs.
2. Run `docker compose up -d --wait postgres`, then `npm run db:migrate`.
3. Run `docker compose --profile workloads up -d --wait workload-db`, then `npm run test:postgres`. Each integration case creates a randomly named database and applies the shared Prisma migrations there. Keep the workload port dedicated to disposable PostgreSQL. Do not forward it to a hosted database.

Tests validate `PG_TEST_ADMIN_URL` before connecting. The local workload guard requires an explicit loopback port, the administrative `postgres` database, no connection query overrides, and a non-production process. It never falls back to `DATABASE_URL` or `DIRECT_URL`. Database benchmark entry points must use the same guard with `PG_BENCH_ADMIN_URL` and create their own disposable databases. The existing Phase 1 benchmark is in memory and opens no connection.

The workload database uses temporary storage for isolation. For recorded PostgreSQL performance comparisons, use the same Docker image, storage configuration and resource limits between runs. Record these settings with each result because temporary storage affects I/O.

## Shared schema and migrations

`prisma/schema.prisma` describes the models. `prisma/migrations/` is the migration history for every environment. SQL migrations retain PostgreSQL checks, partial and expression indexes, and soft-delete semantics. Review generated migrations for these SQL-managed features. The runtime uses the standard `pg` driver. Prisma manages schema validation and migrations.

For a fresh database, run `npm run db:migrate`. For a database created by the previous Phase 2 SQL runner, first back it up and verify its schema and constraints match the initial migration. Then baseline it with `npx prisma migrate resolve --applied 20261211000100_initial` before running deploy. Never baseline an empty or mismatched database.

## Neon deployment

1. Create a Neon PostgreSQL database. Use a migration role with DDL rights and an application role with only the runtime privileges required on the application tables.
2. Store the direct, TLS-enabled migration URL as `DIRECT_URL` in the release environment. Run `npm ci` and `npm run db:migrate` there. Give only the runtime process the pooled, TLS-enabled application `DATABASE_URL`. Use `PG_CONNECTION_MODE=transaction-pooler` and size `PG_POOL_MAX` for the deployment connection budget.
3. With a transaction pooler, the driver omits session timeout startup parameters. Set and verify `lock_timeout` and `statement_timeout` defaults for the runtime role on the target database. Direct application connections use `PG_LOCK_TIMEOUT_MS`, `PG_STATEMENT_TIMEOUT_MS`, and `PG_IDLE_TRANSACTION_TIMEOUT_MS` from the environment. Prisma uses its own direct connection and does not consume those application pool settings.
4. Phase 3 binds to loopback. Deploy it behind an HTTPS reverse proxy on the same host. Supply a deployment-specific `JWT_SIGNING_KEY` and the exact browser `CORS_ORIGINS`. Keep the direct URL and administrator provisioning secrets outside the application process.

Use independently provisioned Neon infrastructure with synthetic data for the later cloud benchmark. Keep its credentials separate from production and from the loopback workload runners. [Neon and Prisma setup](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql)

## Data and deletion behavior

The user table stores a UUID, unique email, constrained role, and nullable Argon2id password hash. Legacy booking owners retain their records and cannot sign in without a password hash. Both event and user foreign keys restrict physical deletion when bookings reference them. Seat counts, ticket quantities and prices use bounded integers. Monetary values are minor currency units, and timestamps use millisecond-precision `timestamptz`. The repository derives the canonical event code using the same case normalization as the in-memory adapter. The database enforces uniqueness of that canonical key among active events.

Event removal locks the event row and refuses deletion while confirmed bookings exist. When removal succeeds, it sets `deleted_at`, excludes the event from catalog reads, and releases its code for reuse. Cancelled bookings still reference the historical event UUID. This keeps history and referential integrity at the cost of retaining tombstones and requiring an active-row predicate in catalog queries.

`PostgresStore` mirrors the Phase 1 repository operations asynchronously. Booking and seat writes commit together. The adapter rejects stale seat snapshots under an event row lock. The synchronous engine continues to use in-memory storage.

## Booking and cancellation transactions

Construct `TransactionalBookings` with a `PostgresStore` and a persisted actor UUID. The application service reuses the Phase 1 eligibility, ownership, pricing and cancellation rules. An injected clock or booking ID generator can make the application deterministic in tests.

The adapter checks out one connection and begins a PostgreSQL `READ COMMITTED` transaction. A purchase locks the active event row before reading the clock or calculating the price and new seat count. It writes the seats and inserts the confirmed booking, and returns the booking only after commit.

Cancellation reads the immutable event reference, locks the event first and then locks the booking row. It rechecks ownership and cancellation status on the locked booking and checks the event start time. It restores seats and conditionally updates a confirmed booking to cancelled in the same transaction. Errors trigger rollback on the same connection.

This lock ordering serializes competing booking and cancellation writes for one event across connections. The existing guarded event-removal path also takes the event lock. The database-backed catalog use cases take the same event lock. Updates preserve seats from the locked snapshot, and seat additions read capacity and confirmed tickets while holding that lock. The low-level snapshot save method is for repository callers that already control update sequencing. Keep transactions short. Lock contention, retry policy, idempotency after an ambiguous commit, and sustained concurrent workload testing remain follow-up work.

## Verification

The integration suite covers migrations, foreign keys, exact monetary and timestamp round-trips, repository parity, transaction rollback, soft deletion and competing writes of stale inventory. Integration tests ran against a dedicated local PostgreSQL 18.3 cluster. The Docker daemon was unavailable on the verification host.

The booking integration tests use temporary PostgreSQL triggers to fail the insert or status update after the trigger confirms that the seat change is visible inside the transaction. After failure, a separate read verifies that the seat change rolled back and the booking is absent or still confirmed. Foreign-key and primary-key failures also exercise rollback.

## Neon runtime deadlines

The Neon runtime uses a dedicated login with schema usage, user lookup, and event and booking read/write permissions. The database-owner login remains on the direct migration URL. Apply deadlines to the runtime login and database pair so administrative work keeps its own defaults:

```sql
ALTER ROLE ticket_runtime IN DATABASE your_database SET lock_timeout = '2s';
ALTER ROLE ticket_runtime IN DATABASE your_database SET statement_timeout = '5s';
ALTER ROLE ticket_runtime IN DATABASE your_database SET idle_in_transaction_session_timeout = '10s';
```

Run these statements over the direct connection with an authorized role. Replace `your_database` with the actual database identifier. After changing role defaults, confirm the settings over fresh pooled connections. Existing PostgreSQL backend sessions may retain their previous settings until recycled. Three fresh Neon pooled clients reported 2s, 5s and 10s. The direct migration login reported 0, 0 and 5min and retained schema creation rights.

The lock deadline limits waiting behind competing writes. The statement deadline limits each SQL command. The idle deadline releases locks held by a stalled transaction. The API maps PostgreSQL lock, statement cancellation, idle transaction termination and deadlock codes to a sanitized `503 DATABASE_BUSY`. Failed transactions roll back when the connection is usable. Lost connections are discarded, and the original failure is preserved if rollback also fails. These are server-side limits and do not define an end-to-end request deadline or make a retry after an ambiguous commit safe. Revisit the values using lock waits, statement latency and timeout rates from the later benchmark on an isolated target.

## Phase 3 Neon staging and runtime grants

Use a dedicated Neon staging branch with synthetic records and separate credentials to verify migrations, registration, login and protected routes in the cloud. Point the migration process at the staging direct URL and the app at the staging pooled URL. Confirm both belong to the staging branch before deploying or inserting test data. Automated integration and benchmark runners continue to require disposable loopback databases. Cloud staging verification requires staging credentials and is separate from the local test suite.

After applying the Phase 3 migration, the role used by the pool needs the existing user lookup grant and column-level permission to register regular users. Apply the following to the dedicated runtime role using the direct operator connection:

```sql
GRANT SELECT ON public.users TO ticket_runtime;
GRANT INSERT (id, email, password_hash) ON public.users TO ticket_runtime;
```

### Account recovery upgrade

Before starting the updated API, run `npm run db:migrate` using the direct migration role. Migration `20261213000100_password_recovery` adds a session version, a binary HMAC digest, the most recent request time and an attempt count. Existing accounts start at version zero. Apply this grant as the operator, replacing the example role with the actual pooled API role.

```sql
GRANT UPDATE (password_hash, session_version, reset_digest, reset_sent_at, reset_attempts)
ON public.users TO ticket_runtime;
```

Verify column access using `has_column_privilege`. The API role must still lack UPDATE on email, role and id. Before enabling recovery across replicas, update every API process and share the same signing key within the environment. Older versions ignore session revocation. If reverting to an older API after a reset, rotate the signing key across replicas before accepting traffic and leave the additive migration in place.

Keep table-level INSERT and UPDATE on users, role mutation, and schema creation with the operator role. Public registration omits the role column and uses the database default. Provision administrators separately with the operator command in [the API guide](API.md). Verify effective privileges for the runtime role before starting an authenticated deployment.

[Phase 6 index and query-plan review](phases/6/PHASE6-REVIEW.md). The checkpoint uses the current Prisma migrations. Local fixtures require loopback PostgreSQL. The Neon probe validates that staging and production endpoint pairs are distinct.

Phase 7 retains the PostgreSQL runtime and migration setup. The caching decision adds no Redis environment variables or Upstash deployment steps. Keep the existing separation between Neon staging and production. [Phase 7 review](phases/7/PHASE7-REVIEW.md)
