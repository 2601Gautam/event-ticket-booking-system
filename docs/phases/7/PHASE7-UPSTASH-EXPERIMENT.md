# Phase 7 managed Redis experiment

This experiment starts from the merged decision to defer Redis at 6a92714. The original decision and baseline stay available. The new results verify feasibility and correctness with managed Upstash. They do not measure a speedup or justify production adoption. [Original review](PHASE7-REVIEW.md) · [No-cache baseline](PHASE7-BENCHMARK.md)

## Read and write behavior

Only the first page of authenticated event listings and searches using category and/or venue is eligible. The key uses the page limit and exact normalized API filter fields in a fixed order. Name searches, date and price ranges, deep pages, event detail, private booking history, and authorization checks go directly to the existing backend. No actor data is stored in Redis.

The application reads through an injected catalog cache port. PostgreSQL still runs all booking, cancellation and inventory mutations. Once a mutation commits, the API advances a shared cache generation. It does that after create, update, archive, seat addition, booking and cancellation. Rejected mutations leave the generation alone. The Redis adapter checks the generation in the same Lua command that writes a cache value. A query started before invalidation cannot repopulate the current generation.

A process shares one in-flight PostgreSQL fill per key and generation, with at most 64 tracked fills. Multiple API instances can still fill the same miss. Distributed locking remains outside this experiment. Each namespace has 64 hashed slots plus one generation key. A slot stores at most 24 KiB of JSON, or at most 1.5 MiB of value payload across the slots, plus Redis overhead. Colliding keys replace each other and cannot return one query's result for another.

The default TTL is 15 seconds with a configured range of 1 to 30 seconds. A stored result expires sooner if one of its events starts. Entries also carry a deadline measured from the start of the database load. Invalid Redis payloads and timeouts fall back to PostgreSQL. The SDK uses a timeout per command and disables retries. Reads can incur one lookup and one fill command. An invalidation failure cannot fail an already committed write. That API instance bypasses Redis for a full configured TTL. Other instances may display an older result until its original TTL expires if invalidation failed. Redis never authorizes or allocates seats.

## Staging configuration

Cache is disabled by default. Keep it disabled in production. Configure an isolated staging Upstash database and set these variables on the staging backend or in its ignored environment file.

| Variable | Value |
| --- | --- |
| EVENT_CACHE_ENABLED | true to opt in, false to use only PostgreSQL |
| APP_ENV | staging |
| STAGING_UPSTASH_REDIS_REST_URL | Upstash staging HTTPS REST URL |
| STAGING_UPSTASH_REDIS_REST_TOKEN | Matching staging REST token |
| EVENT_CACHE_NAMESPACE | staging:house-list by default, unique per independent data environment and shared by its API instances |
| EVENT_CACHE_TTL_MS | 15000 by default |
| EVENT_CACHE_TIMEOUT_MS | 100 by default, accepted range 20 to 1000 |
| DATABASE_URL and STAGING_DATABASE_URL | The runtime Neon URL must match the declared staging host and database. A PostgreSQL URL with an explicit loopback port and no query options is also accepted for local use. |
| PRODUCTION_UPSTASH_REDIS_REST_URL | Optional production endpoint for an additional mismatch check. The production token is never needed. |

Set Redis variables in the backend environment and keep the token out of frontend build variables. The experiment rejects activation outside staging and rejects a production Redis host match when that host is declared. The original local environment supplied the standard Upstash REST variable names for staging. The verification invocation mapped those two values to the staging-specific names in memory. Runtime configuration requires the staging-specific names.

## Verification

- The backend regression run passed 90 tests with no failures, including PostgreSQL and cache integration, security, concurrency and the SDK timeout/recovery test. The opt-in cloud test was excluded from the regular run. The unchanged frontend passed 3 unit tests and 10 component tests, and built successfully. Backend type checking passed.
- Two opt-in tests passed on the configured managed Upstash staging service. The first verified PING, TTL expiry and rejection of a stale write from an independent client. The second verified an authenticated cache hit across two API instances and catalog refresh after an event commit in disposable loopback PostgreSQL. The tests used synthetic data and randomly named staging namespaces, deleted only their own keys, and used a 1000 ms Redis timeout. The timeout/fallback test used a stalled local HTTP peer with the real SDK. Neither verification accessed the production database.
- Reproduce the local suite with an isolated loopback PG_TEST_ADMIN_URL and the standard backend test command. To run the live tests, set the staging variables above, an isolated loopback PG_TEST_ADMIN_URL, DATABASE_URL to that loopback instance for the cloud verification, and RUN_UPSTASH_STAGING_TESTS=1. Run node --test tests/cloud/upstash-event-cache.test.mjs. The live tests use local PostgreSQL fixtures and the configured staging Redis, with no Neon writes.

[Backend test log](../../../qa/phase7-experiment/backend.txt) · [Managed staging test log](../../../qa/phase7-experiment/staging.txt)
