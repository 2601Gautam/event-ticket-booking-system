# Project progress

### Phase 8 deployment preparation, 13 December 2026

[Render Free runbook](DEPLOYMENT.md#hosted-single-worker-checklist) prepared on Windows with Node 24.16.0. Backend type checking passed. With disposable PostgreSQL 18, `node --test --test-concurrency=3` passed 133 of 135 with zero failures and two opt-in managed Upstash cases skipped. Frontend Node tests passed 4/4, Vitest 22/22 and the production build succeeded.

A temporary install using only production dependencies and synthetic environment values returned 200 for liveness, 401 for anonymous events, 204 for allowed login preflight and 403 for an unlisted origin. It did not contact Neon. The one-shot hosted sampler was tested with simulated responses. GitHub Actions, Render, Vercel and real cold/warm measurements remain unverified.

| Phase | Status | Evidence |
|---|---|---|
| 1. In-memory engine | Merged and tagged v0.1.0 | Event and booking rules, deterministic tests, original and indexed in-memory benchmarks |
| 2. PostgreSQL and REST | Merged and tagged v0.2.0 | Prisma migrations, atomic booking and cancellation, REST API, Docker benchmarks |
| 3. Authentication and authorization | Merged and tagged v0.3.0 | Authenticated API, role permissions, staging verification and performance reports |
| 4. Concurrent booking and high-load handling | Awaiting owner review | PostgreSQL concurrency matrix, multi-process tests, Docker saturation and isolated staging results |

Phase 3 merged in `148f54b`. Phase 4 is on `feature/concurrent-booking`. The merge and release tag follow explicit owner approval.

Phase 5 frontend implemented and submitted for review. The release gate is owner approval of the non-squash merge. [Verification](phases/5/PHASE5-RELEASE.md)

Phase 6 baseline checkpoint is ready for review. The optimization comparison and release acceptance remain open. [Review](phases/6/PHASE6-REVIEW.md)

Phase 7 is ready for review as a decision to defer distributed caching. [Decision and regression evidence](phases/7/PHASE7-REVIEW.md)

Phase 7 was released at `v0.7.0` with the optional staging catalog adapter. Phase 8 is in progress on `perf/horizontal-scaling`. The [local scaling experiment](phases/8/PHASE8-SCALING.md) uses shared authentication counters independently of that adapter. No hosted scaling or release is claimed.

Phase 8 local performance and reliability testing recorded [controlled scaling results](phases/8/PHASE8-BENCHMARK.md) and tightened gateway overload behavior. Hosted verification was excluded by the owner. No merge or release has taken place.

Phase 8 is prepared for owner review. [Acceptance and decision records](phases/8/PHASE8-REVIEW.md) link the load study, the gateway regression and the browser replay fix. The merge, synchronization and v0.8.0 release remain pending explicit approval.
