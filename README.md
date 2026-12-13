# Event Ticket Booking System

An event catalog and booking engine with two execution paths. Phase 1 is a single-user TypeScript engine with in-memory storage. Phase 2 added Express and PostgreSQL persistence. Phase 3 protects the REST API with Argon2id passwords, short-lived JWTs, and role-based access. Phase 4 verifies PostgreSQL concurrency across independent API processes and reports overload behavior. Both execution paths use the same pricing, ownership, timing, and inventory rules.

[Phase 8 local scaling experiment](docs/phases/8/PHASE8-SCALING.md) runs one to eight API replicas behind Nginx with a fixed aggregate PostgreSQL budget. Redis coordinates registration and login attempts. Catalog caching remains off by default. The experiment uses disposable local data and leaves the regular single-server startup unchanged.

## Phase 8 review

[Engineering review and decisions](docs/phases/8/PHASE8-REVIEW.md) · [Deployment checklist](docs/DEPLOYMENT.md) · [Final test results](qa/phase8-final/README.md) · [Scaling measurements](docs/phases/8/PHASE8-BENCHMARK.md)

On a growing local budget, four workers passed three 15-second trials at 100 virtual users after the gateway fix. The median was 1,115 successful responses/s, with 63 explicit overload responses in 50,052 requests. All measured workload inventories reconciled. Hosting, long-term stability and loads above the documented gates remain unverified. The production target stays single-worker.

## Run the backend locally

1. Install Node.js 24 or later and Docker with Compose. Run `npm ci`.
2. Copy `.env.example` to `.env` and supply separate local passwords and connection URLs.
3. Start the development database with `docker compose up -d --wait postgres`. Run `npm run db:migrate`.
4. Set `JWT_SIGNING_KEY` as described in the [API startup guide](docs/API.md). Run `npm start`, then register a user or provision an administrator.

The API listens on loopback and requires JWT authentication for event and booking routes. Phase 3 enforces USER and ADMIN roles and booking ownership. House List is the React, TypeScript and Tailwind frontend. Neon is the production database target. The [database guide](docs/POSTGRESQL.md) explains the shared migration history, separate roles, pooler configuration, and workload isolation.

For Phase 1, import `createEngine` from `src/index.ts` and supply a user ID. That path keeps state in memory and loses it on restart.

## Verify

- Run `npm run typecheck` and `npm test`.
- Start the disposable workload database with `docker compose --profile workloads up -d --wait workload-db`. Point `PG_TEST_ADMIN_URL` at its dedicated loopback port and run `npm run test:postgres`. For a single complete run, export that variable before running `node --test --experimental-test-coverage`.
- See the [Phase 3 test report](docs/phases/3/PHASE3-TEST-REPORT.md), [coverage report](docs/phases/3/PHASE3-COVERAGE.md), [security review](docs/phases/3/SECURITY-PHASE3.md), and [architecture](docs/ARCHITECTURE.md). The Phase 4 release run passed 81 tests with no skips and passed type checking. See the [release test log](qa/phase4/PHASE4-RELEASE-TESTS.txt) and [engineering review](docs/phases/4/PHASE4-REVIEW.md).

## Performance

The Phase 1 in-memory benchmark covered 699,300 timed operations per version. The Phase 2 Docker campaign covered 28,800 timed operations across 258 trials with zero unexpected failures and zero inventory discrepancies. At 10,000 events, direct PostgreSQL booking averaged 7.33 ms and cancellation averaged 7.96 ms. Mixed HTTP throughput went from 156 operations per second at one virtual user to 548 at 50. p95 rose from 11.41 ms to 114.32 ms. These local results establish a baseline for the tested workloads.

See [cumulative results](docs/PERFORMANCE.md), the [Phase 2 comparison, charts, and reproduction instructions](docs/phases/2/PHASE2-PERFORMANCE.md), and the [raw Docker runs](benchmarks/results/phase2/phase2-benchmark-docker.json). The [Phase 3 report](docs/phases/3/PHASE3-PERFORMANCE.md) compares matched control and authenticated workloads and keeps the read-only Neon measurements separate.

Phase 4 sustained 787.7 requests per second at 250 mixed virtual users in local Docker during three 15-second trials. The 10-connection default was retained. Separate staging measurements stopped at five virtual users after a trial exceeded its latency threshold. Booking and cancellation are atomic, and repeated cancellation restores inventory only once. Phase 8 adds an optional [booking replay key](docs/API.md). Reconcile history before retrying a purchase made without a key. [Concurrency and performance report](docs/phases/4/PHASE4-STRESS.md)

See the [Phase 8 scaling and reliability results](docs/phases/8/PHASE8-BENCHMARK.md) for the two resource budgets, workload limits and failure recovery observations.

## My AI Usage

I used OpenAI Codex to review the assessment, write failing regression tests, implement shared limits and booking replay, and check the finished product. The review caught a gap between the browser and the API. A double-click test passed even though a duplicate HTTP submission lacked a durable key. Replaying the intercepted request made that gap visible. I also kept the first failed capacity run because a high response rate included thousands of gateway errors. These examples changed the evidence I look for when evaluating generated code. [Original conversation records and pasted requests](prompts/)

I used Codex for the local scaling tests, telemetry, fault injection, regression checks and charts. An isolated gateway test showed that one rejection produced two upstream attempts. Codex revised the Nginx GET policy and repeated the affected workload. The reported results retain rejected requests and failed trials.

In Phase 8 I used Codex to trace per-process state, implement and test shared authentication limits, configure Nginx, verify PostgreSQL-backed booking retries, and measure local replica behavior. Early checks exposed delayed Redis recovery and a pool timeout returning HTTP 500. The owner chose local Redis only. No managed counter verification was performed.

I used Codex to implement the staging-only Upstash adapter, instrument matched Neon workloads, run the regression suites and report both gains and regressions. [Managed experiment results](docs/phases/7/PHASE7-MANAGED-RESULTS.md)

For Phase 7 I used Codex to analyze the preserved PostgreSQL baseline, generate comparable tables from raw results, and rerun the regression suites. The review showed that a fixed-query benchmark measures request cost but cannot establish realistic cross-user cache reuse. That distinction informed the decision to defer Redis. [Phase 7 conversation](prompts/codex-phase-7.jsonl)

For Phase 6 I used Codex to run and interpret the v0.5.0 baseline, examine PostgreSQL execution plans, rerun the regression suites and record the limits of the comparison. The exercise separated evidence of an expensive search plan from evidence needed to justify a new index or cache. [Phase 6 conversation](prompts/codex-phase-6.jsonl)

In Phase 5 I used Codex to implement the React flows, write component and browser tests, and measure the production build. Frontend-skill informed the editorial hierarchy, Impeccable informed the visual audit, and the published UI/UX Pro Max guidance informed form labels, contrast and touch targets. Playwright ran the customer and administrator journeys with a real API and disposable PostgreSQL. The test-first review caught an outdated cancellation dialog and duplicate search resets. Inspecting the Lighthouse request chain led to loading the sign-in form with the shell. [Phase 5 conversation](prompts/codex-phase-5.jsonl)


For Phase 4 I used OpenAI Codex to write concurrency regressions before changing the HTTP deadlock response, build and run the sustained and flash-sale workloads, compare per-process connection pools, and prepare the engineering review. It exercised guarded Neon staging with temporary permissions, reported the setup failure and recovered the role, and documented the threshold that stopped the cloud run. The pool comparison helped distinguish checkout queueing from time spent waiting on row locks. The results led to keeping the existing booking transaction and pool default. [Phase 4 conversation](prompts/codex-phase-4.txt)

I used OpenAI Codex for the Phase 3 security design, test-first authentication changes, authorization review, staging verification, performance runs, and review preparation. Codex used isolated PostgreSQL for destructive fixtures and a separate Neon endpoint for the cloud smoke and read-only timing probe. It preserved both JWT timing runs and distinguished expected throttling from successful requests. I also used it for assessment review, architecture design, test-first implementation, code review, migration and repository development, REST integration, Neon configuration verification, benchmarking, and release preparation. Codex wrote and ran tests and benchmark scripts and used the measured PostgreSQL and Docker output in the reports.

The main benefit was the shorter feedback loop between a failing test, a verified fix, and a reviewable commit. Phase 1 event-management work grouped several behaviors into shared red–green cycles. Later work used separate failing-test and fix commits where applicable. Benchmark smoke runs exposed missing instrumentation and were excluded from the baseline after the harness was corrected. I approved the Phase 1 design and requested the follow-up architecture and database work.

The [Phase 1 conversation](prompts/codex-phase-1.txt) and its [continuation through the Phase 2 review preparation](prompts/codex-phase-2.txt) and the [continuation through Phase 3 review preparation](prompts/codex-phase-3.txt) preserve the visible conversation, with permitted local-path and personal-information redactions.

## Phase 5 frontend

House List provides attendee discovery and booking alongside the admin event catalog. See [local development, deployment preparation, and limitations](docs/phases/5/PHASE5-IMPLEMENTATION.md).

After starting the backend, run `npm --prefix frontend ci` and `npm --prefix frontend run dev`. Open the printed URL and register. Administrator accounts use the separate provisioning command in API.md. Build with `npm --prefix frontend run build`.

![Desktop discovery](qa/phase8-final/discovery.png)

![Mobile ticket selection](qa/phase8-final/detail.png)

[Phase 5 acceptance, accessibility and benchmark results](docs/phases/5/PHASE5-RELEASE.md) · [Deployment instructions](docs/phases/5/PHASE5-IMPLEMENTATION.md#deployment-preparation)

[Phase 6 database and API performance review](docs/phases/6/PHASE6-REVIEW.md)

[Phase 7 caching decision and verification](docs/phases/7/PHASE7-REVIEW.md)

[EC2 staging preparation and cost gates](infra/ec2/README.md) are part of Phase 8. AWS account verification is blocked. Nothing has been provisioned.
