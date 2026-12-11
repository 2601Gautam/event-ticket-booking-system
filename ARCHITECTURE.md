# Phase 1 architecture

## Findings from the original implementation

The three root implementation files mixed records, application orchestration, storage contracts and runtime defaults. The booking service imported the event service file to reach a record type and kept purchase and cancellation rules beside storage calls. The in-memory adapter imported both service files for their contracts. The import graph was acyclic, but changing either service could affect modules that only needed a record or port. The event service also had a stale `Store` annotation that Node's type stripping did not diagnose. Callers wired stores, clocks and user identity themselves, and errors had messages as their only machine-readable discriminator.

## Layout and dependency flow

| Location | Responsibility |
|---|---|
| `src/events/event.ts` | Event records, validation, start-time and inventory rules. |
| `src/events/event-service.ts` | Catalog commands, upcoming listing and search. |
| `src/events/event-repository.ts` | Catalog storage contract, including the confirmed-ticket aggregate required for seat additions and deletion. |
| `src/bookings/booking.ts` | Booking records, eligibility, pricing and cancellation transitions. |
| `src/bookings/booking-service.ts` | Purchase, cancellation and history use cases for the configured actor. |
| `src/bookings/booking-repository.ts` | Booking reads and one joint event-and-booking write contract. |
| `src/shared/engine-error.ts` | Stable error codes and readable messages. |
| `src/infrastructure/memory-store.ts` | In-memory records, event-code index and persistence of prepared writes. |
| `src/index.ts` | In-process entry point and composition root. |
| `tests/unit/`, `tests/integration/`, `benchmarks/` | Pure rule tests, service and adapter regression tests, and performance workloads. |

The entry point constructs the services and adapter. Services depend on domain rules and their repository contracts. The adapter implements those contracts and consumes domain record types. Booking rules use the event record and its time predicate directly. The event domain has no dependency on bookings. The memory adapter is shared because booking writes update two records as one operation. A second adapter or generic repository would add indirection without serving another Phase 1 use case.

There is no presentation layer in this phase. In-process callers use `createEngine({ userId })` and its `events` and `bookings` services. The composition root accepts an optional clock and ID generators. Event timestamps use epoch milliseconds, and prices use integer minor currency units. Existing root imports and the benchmark command are compatibility entry points.

## SOLID review

- **Single responsibility.** Domain functions calculate or validate state transitions. Application services select records, invoke rules, and write results. The adapter owns storage details.
- **Open/closed.** A new caller can reuse the service entry points, and domain rules can be reused in new orchestration. Changing a persistence mechanism does not change booking arithmetic, ownership checks or time boundaries.
- **Liskov substitution.** An adapter must preserve case-insensitive code uniqueness, snapshot isolation from callers, and all-or-nothing booking writes. Equivalent method names alone do not satisfy the contract.
- **Interface segregation.** Catalog and booking services receive their own operation-shaped contracts. The event service reads an aggregate count rather than booking records.
- **Dependency inversion.** Core rules consume data and time values. Services depend on ports. Clock and ID defaults use the platform and can be overridden. The composition root is the only new entry point that knows the concrete adapter.

## Future boundary

The current repository methods and service API are synchronous. PostgreSQL requires asynchronous ports and a transaction that spans the reads, rule evaluation and writes. The joint write contract expresses which records must change together. Concurrent booking, cancellation, deletion and seat addition also require locking or version checks around their read-modify-write sequences. Enforce event-code and ID uniqueness at the database boundary. These changes belong to application orchestration and infrastructure, with the existing pure rules reused inside the transaction.

A future delivery adapter can derive the actor from authentication, enforce administrative authorization and map error codes to transport responses. The engine still enforces booking ownership. Cache catalog queries behind the read side once invalidation semantics are defined. Keep inventory decisions on authoritative state.

Run `npm test` for unit and integration suites. Run `node --expose-gc benchmark.mjs benchmark-output.json` for a performance run. The checked-in performance results describe their original commits.

