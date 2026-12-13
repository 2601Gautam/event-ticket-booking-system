# House List · Event Ticket Booking System

House List lets attendees search upcoming events, book tickets and cancel purchases. Administrators manage event details, images and seats. The React frontend calls a TypeScript REST API. PostgreSQL enforces inventory changes in the same transaction as each booking or cancellation.

[Local setup](#run-the-backend-locally) · [Phase results](#performance-by-phase) · [REST API](docs/API.md) · [Architecture](docs/ARCHITECTURE.md) · [Deployment](docs/DEPLOYMENT.md) · [Project progress](docs/PROGRESS.md)

## Performance by phase

Each pair starts at zero and has its own scale. Higher throughput is better. Lower latency is better. The workloads change across phases, so compare bars only within a panel. The linked reports contain the original measurements and test conditions.

### Phases 1–4 · Booking engine, persistence and security

![Four comparisons of event creation, mixed API load, JWT verification and pool size](docs/figures/phases-1-4.svg)

| Phase | What we measured | Decision |
|---|---|---|
| [1 · In-memory engine](docs/PERFORMANCE.md) | At 10,000 initial events, creation rose from 1,227 to 470,798 operations/s. | Index event codes to avoid scanning the catalog on every insert. |
| [2 · PostgreSQL and REST](docs/phases/2/PHASE2-PERFORMANCE.md) | Increasing load from 1 to 50 virtual users raised throughput from 156 to 548 requests/s. p95 rose from 11.4 to 114.3 ms. | Use this as the persistent API baseline. Both runs used the same implementation. |
| [3 · Authentication](docs/phases/3/PHASE3-PERFORMANCE.md) | Reusing the signing key reduced mean JWT verification time from 0.1408 to 0.1049 ms in the single-client microbenchmark. | Reuse the key while verifying each token. The measurement excludes HTTP and database work. |
| [4 · Concurrency](docs/phases/4/PHASE4-STRESS.md) | At 100 virtual users, 30 connections gained 9.6% mixed throughput over 10. Transaction p95 rose from 23.8 to 64.7 ms. | Keep the default pool at 10. The larger pool tripled the connection budget. |

### Phases 5–8 · Browser, database, caching and scaling

![Four comparisons of mobile loading, database load, repeated search and gateway policy](docs/figures/phases-5-8.svg)

| Phase | What we measured | Decision |
|---|---|---|
| [5 · React frontend](docs/phases/5/PHASE5-RELEASE.md) | Median simulated mobile Largest Contentful Paint fell 67.6%, from 2,337 to 757 ms. Desktop search took 16.8% longer. | Load sign-in with the app shell. Treat Lighthouse results as lab measurements. |
| [6 · Query profiling](docs/phases/6/PHASE6-REVIEW.md) | At 50 and 100 virtual users, throughput barely changed while mean trial p95 rose from 123 to 224 ms. | Keep the existing indexes pending a matched optimization run. [Baseline data](docs/phases/7/PHASE7-BENCHMARK.md) |
| [7 · Managed cache](docs/phases/7/PHASE7-MANAGED-RESULTS.md) | On Neon and Upstash staging, repeated search p95 fell 62.6% and SQL calls halved. Diverse searches saved no SQL and lost 43.3% throughput. | Leave catalog caching off by default. PostgreSQL always decides seat availability. |
| [8 · Load balancing](docs/phases/8/PHASE8-BENCHMARK.md) | With four local workers and 50 clients, median successful requests/s rose from 909 to 1,049. Median p95 fell from 152 to 83 ms across three trials per policy. | Stop Nginx from retrying explicit overload responses. |

At 100 clients the original Phase 8 run stopped after one failed trial. The revised policy delivered a median of **1,115 successful requests/s** over three 15-second trials, with 63 overload responses in 50,052 requests. All measured inventories reconciled. These short local runs do not establish hosted capacity.

[Scaling architecture](docs/phases/8/PHASE8-SCALING.md) · [Engineering review](docs/phases/8/PHASE8-REVIEW.md) · [Regression results](qa/phase8-final/README.md) · [Benchmark archive](benchmarks/results/)

Regenerate the charts from the committed report tables with `node scripts/phase-charts.mjs` from the repository root.

## Run the backend locally

1. Install Node.js 24 or later and Docker with Compose. Run `npm ci`.
2. Copy `.env.example` to `.env` and supply separate local passwords and connection URLs.
3. Start the development database with `docker compose up -d --wait postgres`. Run `npm run db:migrate`.
4. Set `JWT_SIGNING_KEY` as described in the [API startup guide](docs/API.md). Run `npm start`, then register a user or provision an administrator.

The API listens on loopback and requires JWT authentication for event and booking routes. Phase 3 enforces USER and ADMIN roles and booking ownership. House List is the React, TypeScript and Tailwind frontend. Neon is the production database target. The [database guide](docs/POSTGRESQL.md) explains the shared migration history, separate roles, pooler configuration, and workload isolation.

For [account alerts, password recovery and booking receipts](docs/DEPLOYMENT.md#account-email-and-password-recovery), apply the [recovery migration and runtime grants](docs/POSTGRESQL.md#account-recovery-upgrade) and configure Brevo on the API. Email is disabled by default. Use **Forgot password?** on the sign-in screen to request a six-digit code. Outside production, only the test inbox can receive messages and recover its account.

For Phase 1, import `createEngine` from `src/index.ts` and supply a user ID. That path keeps state in memory and loses it on restart.

## Run the frontend

After starting the API, run `npm --prefix frontend ci` and `npm --prefix frontend run dev`. Open the URL printed by Vite. Use the [admin provisioning instructions](docs/API.md) for administrator accounts. Build with `npm --prefix frontend run build`.

![Event discovery on desktop](qa/phase8-final/discovery.png)

<details>
<summary>Mobile ticket selection</summary>

![Mobile ticket selection](qa/phase8-final/detail.png)

</details>

## Verify

- Run `npm run typecheck` and `npm test` from the root. For frontend checks run `npm --prefix frontend test` and run `npx vitest run` inside `frontend/`.
- Start the disposable database with `docker compose --profile workloads up -d --wait workload-db`. Point `PG_TEST_ADMIN_URL` at its dedicated loopback port and run `npm run test:postgres`. Keep hosted credentials out of these tests.
- After a frontend production build, set `PG_TEST_ADMIN_URL` in your shell to a disposable local database server and run `node --test frontend/qa/recovery.mjs`. Set `PLAYWRIGHT_CHANNEL=chrome` to use installed Chrome. The check captures emails in memory and writes synthetic previews under `frontend/test-results/mail/`. No provider credentials are needed.
- See the [security review](docs/phases/3/SECURITY-PHASE3.md), [concurrency review](docs/phases/4/PHASE4-REVIEW.md) and [browser test instructions](docs/phases/5/PHASE5-RELEASE.md).

## Repository map

The root contains the README, contributor instructions and tooling configuration. Run the in-memory benchmark with `node --expose-gc benchmarks/phase1.mjs benchmark-output.json`. For direct TypeScript imports, use the [module paths](docs/ARCHITECTURE.md#layout-and-dependency-flow) in place of the old root wrappers.

| Path | Contents |
|---|---|
| [src/](src/) | Domain rules, services, HTTP routes and storage adapters |
| [frontend/](frontend/) | React, TypeScript and Tailwind application |
| [prisma/](prisma/) | Database schema and migrations |
| [tests/](tests/) | Backend unit, integration and PostgreSQL tests |
| [infra/](infra/) | Local Nginx scaling setup and archived EC2 configuration |
| [benchmarks/](benchmarks/) | Runners, [archived data](benchmarks/results/) and [scaling lab](benchmarks/scale8/) |
| [qa/](qa/) | Test logs, browser captures and accessibility evidence |
| [docs/](docs/) | Operating guides and [phase reports](docs/phases/) |
| [scripts/](scripts/) | Project utilities and chart generation |
| [prompts/](prompts/) | Assessment conversation records |

## Deployment status

[Deploy on Render Free and Vercel](docs/DEPLOYMENT.md#hosted-single-worker-checklist) using the [single-worker Blueprint](render.yaml), GitHub Actions checks and Neon PostgreSQL. Redis is disabled in this profile. The [Docker and Nginx lab](benchmarks/scale8/README.md) remains local. No hosted latency or deployment is claimed.

## My AI Usage

Codex prepared the Render release profile, archived the EC2 workflow and tested the production dependency install and local HTTP checks. Account limits and live deployment still require verification.

I used Codex to replace device alerts with optional email receipts and troubleshoot a sender mismatch. Brevo reported delivery of the earlier plain-text receipt. For the new HTML templates and password recovery flow, Codex used frontend-skill and Impeccable to guide layout, tests against disposable PostgreSQL to check concurrent resets, and Playwright with a captured test inbox to verify sign-in after a password change. Brevo sandbox checks validated the five request formats without sending real messages.

I used Codex to reorganize the project, check documentation links, and generate the phase charts from the archived measurements. The charts distinguish load sweeps from implementation changes.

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
