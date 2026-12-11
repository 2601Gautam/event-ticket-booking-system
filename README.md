# Event Ticket Booking System

An event catalog and booking engine with two execution paths. Phase 1 is a single-user TypeScript engine with in-memory storage. Phase 2 added Express and PostgreSQL persistence. Phase 3 protects the REST API with Argon2id passwords, short-lived JWTs, and role-based access. Both execution paths use the same pricing, ownership, timing, and inventory rules.

## Run Phase 3 locally

1. Install Node.js 24 or later and Docker with Compose. Run `npm ci`.
2. Copy `.env.example` to `.env` and supply separate local passwords and connection URLs.
3. Start the development database with `docker compose up -d --wait postgres`. Run `npm run db:migrate`.
4. Set `JWT_SIGNING_KEY` as described in the [API startup guide](API.md). Run `npm start`, then register a user or provision an administrator.

The API listens on loopback and requires JWT authentication for event and booking routes. Phase 3 enforces USER and ADMIN roles and booking ownership. The frontend remains a later-phase acceptance item. Neon is the production database target. The [database guide](POSTGRESQL.md) explains the shared migration history, separate roles, pooler configuration, and workload isolation.

For Phase 1, import `createEngine` from `src/index.ts` and supply a user ID. That path keeps state in memory and loses it on restart.

## Verify

- Run `npm run typecheck` and `npm test`.
- Start the disposable workload database with `docker compose --profile workloads up -d --wait workload-db`. Point `PG_TEST_ADMIN_URL` at its dedicated loopback port and run `npm run test:postgres`. For a single complete run, export that variable before running `node --test --experimental-test-coverage`.
- See the [Phase 3 test report](PHASE3-TEST-REPORT.md), [coverage report](PHASE3-COVERAGE.md), [security review](SECURITY-PHASE3.md), and [architecture](ARCHITECTURE.md).

## Performance

The Phase 1 in-memory benchmark covered 699,300 timed operations per version. The Phase 2 Docker campaign covered 28,800 timed operations across 258 trials with zero unexpected failures and zero inventory discrepancies. At 10,000 events, direct PostgreSQL booking averaged 7.33 ms and cancellation averaged 7.96 ms. Mixed HTTP throughput went from 156 operations per second at one virtual user to 548 at 50. p95 rose from 11.41 ms to 114.32 ms. These local results establish a baseline for the tested workloads.

See [cumulative results](PERFORMANCE.md), the [Phase 2 comparison, charts, and reproduction instructions](PHASE2-PERFORMANCE.md), and the [raw Docker runs](phase2-benchmark-docker.json). The [Phase 3 report](PHASE3-PERFORMANCE.md) compares matched control and authenticated workloads and keeps the read-only Neon measurements separate.

## My AI Usage

I used OpenAI Codex for the Phase 3 security design, test-first authentication changes, authorization review, staging verification, performance runs, and review preparation. Codex used isolated PostgreSQL for destructive fixtures and a separate Neon endpoint for the cloud smoke and read-only timing probe. It preserved both JWT timing runs and distinguished expected throttling from successful requests. I also used it for assessment review, architecture design, test-first implementation, code review, migration and repository development, REST integration, Neon configuration verification, benchmarking, and release preparation. Codex wrote and ran tests and benchmark scripts and used the measured PostgreSQL and Docker output in the reports.

The main benefit was the shorter feedback loop between a failing test, a verified fix, and a reviewable commit. Phase 1 event-management work grouped several behaviors into shared red–green cycles. Later work used separate failing-test and fix commits where applicable. Benchmark smoke runs exposed missing instrumentation and were excluded from the baseline after the harness was corrected. I approved the Phase 1 design and requested the follow-up architecture and database work.

The [Phase 1 conversation](prompts/codex-phase-1.txt) and its [continuation through the Phase 2 review preparation](prompts/codex-phase-2.txt) and the [continuation through Phase 3 review preparation](prompts/codex-phase-3.txt) preserve the visible conversation, with permitted local-path and personal-information redactions.
