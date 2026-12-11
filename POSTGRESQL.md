# PostgreSQL persistence

## Local setup

1. Use Node.js 24 or later and install dependencies with `npm ci`.
2. Copy `.env.example` to `.env`. Set a local password and use its URL-encoded value in both connection URLs. The development and test URLs use the Compose port, which defaults to 5433.
3. Start the local server with `docker compose up -d --wait postgres`.
4. Run `npm run db:migrate` to migrate the development database.
5. Run `npm run test:postgres` for integration tests and `npm test` for the regular suite. To include PostgreSQL tests in the regular suite, export `PG_TEST_ADMIN_URL` in the shell first.

The dedicated PostgreSQL test server needs a role that can create databases. Each integration case creates its own randomly named database and drops it during teardown. The test runner uses the URL database only as an administrative connection. Use a dedicated local or CI PostgreSQL instance for this command.

The migration runner applies versioned SQL in order, records successful versions, and serializes concurrent migration runners with a transaction-scoped advisory lock. Apply new schema changes in a new migration file. `DATABASE_URL` configures the pool, and `PG_POOL_MAX` defaults to 10. The caller owns pool shutdown. `PG_LOCK_TIMEOUT_MS` defaults to 2000 and `PG_STATEMENT_TIMEOUT_MS` defaults to 15000. These PostgreSQL session settings apply per statement, including commands in transactions. For deliberately longer local migration statements, override the statement timeout when running the migration command.

## Data and deletion behavior

The user table stores a UUID and unique email. It supports persisted booking ownership and leaves credential handling for the authentication phase. Both event and user foreign keys restrict physical deletion when bookings reference them. Seat counts, ticket quantities and prices use bounded integers. Monetary values are minor currency units, and timestamps use millisecond-precision `timestamptz`. The repository derives the canonical event code using the same case normalization as the in-memory adapter. The database enforces uniqueness of that canonical key among active events.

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
