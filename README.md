# Event Ticket Booking Engine

Phase 1 is a single-user, in-memory TypeScript engine for event management and ticket booking. It supports event creation, editing, deletion, upcoming listings, search and filters, seat additions, ticket purchases, cancellation, and user booking history. It preserves purchase totals and cancelled records. A purchase or cancellation writes the booking and updated inventory together.

## Setup

Use Node.js 24 or later. Run `npm ci` from the repository root before testing. For database setup, migrations, and isolated PostgreSQL tests, see [PostgreSQL persistence](POSTGRESQL.md). From the repository root run:

```powershell
npm test
node --test --experimental-test-coverage
node --expose-gc benchmark.mjs benchmark-output.json
```

Import `createEngine` from `src/index.ts` and pass a `userId` to construct the in-memory event and booking services. Pass a clock to exercise time-dependent rules deterministically. Event timestamps use epoch milliseconds and prices use integer minor currency units.

## Phase 1 scope

The engine holds data in one process. A restart loses all data. It provides no concurrent booking guarantees across processes. Those Phase 1 measurements exclude persistence, network requests, authentication and frontend overhead. The Phase 2 branch adds PostgreSQL repositories, migrations, and a local REST API. See the [REST API contract and startup guide](API.md). The synchronous engine described above still uses memory.

See the [architecture review](ARCHITECTURE.md) and [checkpoint test report](CHECKPOINT-TEST-REPORT.md). The [earlier test report](TEST-REPORT.md) records a historical test run.

## Measured performance

The AMD Ryzen 7 5800HS Windows host ran Node.js 24.16.0. Both benchmark versions completed 189 runs and 699,300 timed operations using catalogs and sequential workloads of 100, 1,000 and 10,000. Both recorded zero unexpected failures and passed every inventory check. The optional 100,000 tier was skipped because of the cost of the paired workload on the original implementation.

At 10,000 starting events and 10,000 create operations, indexing normalized event codes changed mean creation latency from 0.82124 ms to 0.00198 ms and measured throughput from 1,227 to 470,798 operations per second. These are historical measurements of commits `0dcaed1` and `0284266`, respectively. See the [performance report](PERFORMANCE.md), [baseline raw data](benchmark-baseline.json), and [indexed raw data](benchmark-indexed.json).

## My AI Usage

I used OpenAI Codex throughout Phase 1 to interpret the assessment, discuss the architecture, write and run tests, implement and review the engine, build and run the benchmark, refactor the modules, and prepare this checkpoint. Codex made the AI-assisted commits and added its co-author trailer. The benchmark values come from recorded runs.

Codex shortened the feedback loop by running failing tests before fixes and comparing the original and indexed workloads. The first event-management implementation grouped several features into shared red–green batches. Later booking, cancellation and regression fixes used separate test and implementation commits where applicable. I reviewed the Phase 1 design and requested a further architecture review after the initial implementation.

I also used Codex for Phase 2 persistence design, migration and repository tests, transactional booking, REST integration, and verification on a real PostgreSQL instance.

See [the Codex conversation](prompts/codex-phase-1.txt) for the visible conversation through the checkpoint capture.
