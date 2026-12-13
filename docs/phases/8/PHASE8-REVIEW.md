# Phase 8 engineering review

**Review status** — Candidate on `perf/horizontal-scaling`, pending owner approval. The verified Phase 7 release is `v0.7.0` on `e576110`. Local main at `8fbf2df` combined that release with fifteen local development commits at the owner's direction. The PR therefore includes the earlier frontend, artwork and session work. The Phase 8 version tag is reserved for the verified merge commit.

## Assessment verification

| Requirement | Implementation and checks |
|---|---|
| Persistent, protected REST API | Express and TypeScript with the existing Prisma migrations and PostgreSQL driver. [Route contracts](../../API.md) include register and login, protected upcoming events, combined search, create, update, delete, add seats, purchase, owner history and cancellation. |
| Authentication and roles | Argon2id, signed expiring JWTs, current database role on protected requests and owner checks independent of role. [Security tests](../../../tests/postgres/security-api.test.mjs) and [authorization tests](../../../tests/postgres/authorization.test.mjs) run with real local PostgreSQL. Browser restoration uses the signed cookie without extending expiry. |
| Event integrity | Unique IDs and canonical codes on creation and edit, validated metadata, date, price and inventory. Archive preserves history and rejects deletion with outstanding confirmed bookings. |
| Ticket purchase | Positive whole quantities, upcoming event and current availability under a PostgreSQL row lock. Price and total use safe integer minor units. The stored record includes the actor, event, timestamp, quantity, total and status. Database failures roll back both writes. |
| Cancellation | Only the owner can cancel a confirmed booking before the start. The service locks the event before the booking, rechecks status, restores inventory once and retains the original record. [Transactional tests](../../../tests/postgres/transactional-bookings.test.mjs). |
| React SPA | React, TypeScript and Tailwind with authenticated discovery and filters, ticket selection, disabled sold-out/started controls, history, cancellation and role-gated admin forms. [Browser flows](../../../frontend/tests/flows.spec.ts) include responsive layouts, image handling and seat management. |
| Delivery | README, application screenshots, setup, original conversation records, test logs, prior reports, comparison tables and ADRs are tracked. The repository is private. Use the Git bundle submission route unless public visibility is separately authorized. |

The review found that the UI prevented double clicks but omitted the new transport replay key. A Playwright interception sent one browser request twice and initially failed on the absent header. The client now generates a UUID per purchase submission. The test verifies both response IDs, the single deduction and the final booking list after dropping the client response. Do not retry with a fresh key after uncertainty. A separate manual submission creates a distinct intent. No general exactly-once guarantee exists for unkeyed purchases or repeated seat additions.

## Architecture review

| Principle | Evidence and boundary |
|---|---|
| Single responsibility | Edge middleware owns admission and tracing. Identity, event and booking services own their use cases. Only the database adapter manages SQL and connection release. |
| Open/closed | Shared limits plug into existing login and registration guards. Gateway strategy and replica counts are configuration. No booking rule depends on worker placement. |
| Liskov substitution | Common repository tests cover interchangeable operations. In-memory execution is restricted to the original single-user model. It cannot replace transactional PostgreSQL in the scaled deployment. |
| Interface segregation | The app injects the IP decision and account reservation separately from the catalog cache. Booking operations depend on a transaction-scoped repository. |
| Dependency inversion | The HTTP composition root supplies repositories, identity policy and optional Redis callbacks. Domain rules do not import Express, Docker, Nginx or Redis. |

### ADR 8.1 · Keep PostgreSQL authoritative

A worker-local lock cannot coordinate replicas. Use the existing READ COMMITTED transactions, event-first ordering and booking primary key. The optional SHA-256-derived receipt ID scopes a key to owner and event. Replays with changed quantity or incompatible expected price fail. A cancellation preserves the original receipt, so replay never restores a cancelled purchase. Hot-event serialization is intentional. No separate reservation store, queue or transaction retry loop was added.

### ADR 8.2 · Route without affinity and preserve overload signals

Use round robin by default. Least connections helped the eight-worker fixed-budget sample but regressed smaller configurations. The gateway retries transport failures, timeouts, 502 and 504 only on GET and never retries mutations. The isolated overload check failed with two upstream calls per rejected read and passed after removing 503 from the retry list. Upstream 503 and Retry-After now reach the caller. [Failure records and corrected comparison](PHASE8-BENCHMARK.md#respecting-overload-responses).

### ADR 8.3 · Share authentication limits independently of catalog caching

Single-worker startup defaults to local counters. Shared mode coordinates IP and global fixed windows and per-account rolling login reservations. The gateway replaces forwarding headers. Only the specified ingress IP is trusted. Redis errors deny new login and registration. Authenticated operations continue with live JWT and role verification. Catalog caching remains disabled by default. Local Redis loss resets its data. The outage test preserved the data and disconnected the bridge.

### ADR 8.4 · Bound the connection budget across the whole service

The old per-process pool of ten could allow 80 connections at eight workers. A lab cap of 16 across 1, 2, 4 or 8 workers limits pools to 16, 8, 4 or 2. Actual deployment count must match configuration, including rolling overlap. The local PostgreSQL limit of 100 is not a Neon entitlement. Per-statement timeouts, acquisition deadlines and a 64-request admission limit per process reduce queue growth. None imposes an end-to-end transaction deadline. On termination readiness changes, HTTP drains and the pool closes. A client disconnection can still leave SQL running. The existing locks and durable receipt provide recovery.

## Capacity and cost

- Four growing-budget workers passed three 15-second windows with 100 clients after the gateway change. Median successful throughput was 1,115 requests/s with 145 ms p95 and 236 ms p99. Of 50,052 requests, 63 received explicit overload responses. The initial failed run remains in the report.
- With two CPUs fixed across the service, eight workers lost 53.2% throughput against one in the ten-client balanced test. With one CPU per worker, eight gained 140.3% against one but reached only 30.0% of ideal linear scaling. Database queueing, contended event rows, CPU scheduling, Redis bridge latency and the single local ingress remain constraints.
- The [controlled report](PHASE8-BENCHMARK.md) includes stop conditions, latency tails, scaling efficiency, per-worker resources, observed waits, authentication limits and recovery timings. The original [short pilot](PHASE8-SCALING.md) remains separate. No result supports 250 sustained clients or a hosted service level.
- All experiments used local, disposable infrastructure. No new hosted resources or billing changes. [Render Free](https://render.com/docs/free) provides 750 monthly workspace hours and [does not offer scaled replicas](https://render.com/docs/scaling). [Neon Free](https://neon.com/pricing) lists 100 CU-hours and 5 GB transfer per project per month. [Upstash Free](https://upstash.com/pricing/redis) lists 500,000 monthly commands and 250 MB storage. Actual account balances, WAN latency, provider failover and cold starts were not measured.

## Release controls

[Deployment checklist](../../DEPLOYMENT.md) · [Final test report](../../../qa/phase8-final/README.md) · [Architecture](../../ARCHITECTURE.md)

All incoming commits have Codex co-authorship. All Phase 8 commits preserve two empty lines before the trailer. The inherited artwork commit `79b270d` has one. No history was rewritten. Keep the PR open pending explicit owner approval. After approval, use a merge commit, verify both parents against the reviewed head and main, fast-forward local main, then check both tag namespaces for a collision before creating an annotated `v0.8.0`. Never move an existing tag.
