# Hosted release and local experiments

```mermaid
flowchart LR
  Git[GitHub main] --> CI[Actions regression checks]
  CI -->|after checks pass| API[Render Free / one Express worker]
  Git -->|Git integration| UI[Vercel / React]
  UI -->|browser HTTPS and exact CORS| API
  API -->|TLS / up to four connections| Pool[Neon transaction pooler]
  Pool --> DB[(Neon PostgreSQL)]
  Operator[Release operator] -->|direct migration role| DB
  API -. optional HTTPS mail .-> Mail[Brevo]
  subgraph Local scaling lab only
    Driver[Load driver] --> Nginx
    Nginx --> Workers[Express replicas]
    Workers --> LocalDB[(Disposable PostgreSQL)]
    Workers --> Redis[Local shared rate counters]
  end
```

The [hosted configuration](DEPLOYMENT.md#hosted-single-worker-checklist) keeps provider validation at startup. Application services and transactions are unchanged. The single process uses memory counters. Staging-only Upstash experiments remain opt-in. A restart loses counters but leaves sessions verifiable with the same signing key and database session version. The local scaling results do not establish hosted capacity.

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

There is no presentation layer in this phase. In-process callers use `createEngine({ userId })` and its `events` and `bookings` services. The composition root accepts an optional clock and ID generators. Event timestamps use epoch milliseconds, and prices use integer minor currency units. Use the service and store paths in the table for direct imports. The former root forwarding files were removed during the repository cleanup.

## SOLID review

- **Single responsibility.** Domain functions calculate or validate state transitions. Application services select records, invoke rules, and write results. The adapter owns storage details.
- **Open/closed.** A new caller can reuse the service entry points, and domain rules can be reused in new orchestration. Changing a persistence mechanism does not change booking arithmetic, ownership checks or time boundaries.
- **Liskov substitution.** An adapter must preserve case-insensitive code uniqueness, snapshot isolation from callers, and all-or-nothing booking writes. Equivalent method names alone do not satisfy the contract.
- **Interface segregation.** Catalog and booking services receive their own operation-shaped contracts. The event service reads an aggregate count rather than booking records.
- **Dependency inversion.** Core rules consume data and time values. Services depend on ports. Clock and ID defaults use the platform and can be overridden. The composition root is the only new entry point that knows the concrete adapter.

## Future boundary

The current repository methods and service API are synchronous. PostgreSQL requires asynchronous ports and a transaction that spans the reads, rule evaluation and writes. The joint write contract expresses which records must change together. Concurrent booking, cancellation, deletion and seat addition also require locking or version checks around their read-modify-write sequences. Enforce event-code and ID uniqueness at the database boundary. These changes belong to application orchestration and infrastructure, with the existing pure rules reused inside the transaction.

A future delivery adapter can derive the actor from authentication, enforce administrative authorization and map error codes to transport responses. The engine still enforces booking ownership. Cache catalog queries behind the read side once invalidation semantics are defined. Keep inventory decisions on authoritative state.

Run `npm test` for unit and integration suites. Run `node --expose-gc benchmarks/phase1.mjs benchmark-output.json` for a performance run. The checked-in performance results describe their original commits.

# Phase 2 architecture review

## Layers and dependency direction

Express routes validate path, query and JSON input, then delegate to the asynchronous event and booking services. The services own use-case sequencing and depend on feature-specific repository ports, injected clocks and ID generators. Rules in the event and booking modules operate on records and values. They import neither Express nor PostgreSQL. The local composition root supplies a PostgreSQL adapter and a fixed development actor. The HTTP application can also accept substituted use cases for tests without opening a database connection.

## SOLID assessment

| Principle | Assessment |
|---|---|
| Single responsibility | Rules, request validation, application orchestration and SQL live at separate boundaries. `PostgresStore` remains a shared adapter for event and booking mutations because those operations coordinate on the same event rows. |
| Open/closed | New delivery adapters can reuse the application ports and rules. Pagination and timeout policy changed at the read and infrastructure boundaries without changing pricing, ownership or seat arithmetic. |
| Liskov substitution | The repository contract tests verify shared memory and PostgreSQL behavior for supported operations. The synchronous memory engine is a compatibility entry point. Asynchronous transaction ports require an adapter that honors locking, rollback and snapshot semantics. |
| Interface segregation | Event mutations and booking mutations have separate transaction-scoped capabilities, even though the PostgreSQL class supplies both. Neither application service receives a connection pool or a general SQL executor. |
| Dependency inversion | Runtime wiring owns the concrete adapter. Controllers depend on the relevant operations, services own their ports, and the adapter maps database rows and errors to application types. |

Query filter types live at the event repository boundary, where readers and services can share them without importing the synchronous service. Request validation rejects malformed input before invoking a use case. Domain validation still protects business rules for non-HTTP callers. Central error mapping preserves stable client codes, keeps unexpected database details out of responses, and distinguishes temporary database timeouts from unexpected failures.

## Architectural decisions and trade-offs

- **Bound collection reads in SQL.** Upcoming events, filtered search, and booking history use `limit` and `offset` with stable timestamp and UUID ordering. The API defaults to 100 records and fetches at most one extra row to determine whether another page exists. Small responses retain their `data` arrays. Larger responses now require pagination. No count query or per-row related query is executed. Large offsets still incur PostgreSQL work, and concurrent inserts or deletes can shift rows between pages. [PostgreSQL LIMIT and OFFSET](https://www.postgresql.org/docs/18/queries-limit.html)
- **Preserve inventory transaction correctness.** Event mutation locks the event before reading or changing inventory. Cancellation retains the initial booking lookup to resolve the event and reject obvious ownership or status failures, then revalidates the booking under an event-first lock order. The extra read supports that ordering. Deletion needs an existence check for confirmed bookings. Seat additions still need the confirmed ticket sum to enforce the capacity bound.
- **Bound database work and release resources.** Pools have a checkout deadline and per-connection PostgreSQL statement and lock deadlines. Transactions roll back on rejection and discard the connection if rollback fails. Shutdown drains HTTP before closing the pool. The deadlines bound server-side SQL and lock waits per statement. A network partition or an ambiguous commit still needs a separate recovery and retry policy. [PostgreSQL client connection defaults](https://www.postgresql.org/docs/18/runtime-config-client.html)
- **Keep constraints and history explicit.** UUID keys and restrictive foreign keys preserve references. Prices and inventory use bounded integer columns, and timestamps preserve the instant. Soft deletion retains booked event history and permits code reuse. The canonical code key is maintained by the application adapter, so external writers must apply the same normalization. Search substring matching still evaluates candidate text and PostgreSQL collation affects non-ASCII case matching.

The collection routes execute one SQL query each, with no N+1 behavior. Book and cancel issue a fixed number of commands inside one transaction. Existing indexes support active start-time ordering, owner history and confirmed booking lookups. Deeper query-plan tuning, keyset pagination and contention measurement can be evaluated against representative workloads.

## Phase 2 runtime and storage

```mermaid
flowchart LR
    Client[Local HTTP client] --> HTTP[Express routes and validation]
    HTTP --> UseCases[Event and booking application services]
    UseCases --> Rules[Shared domain rules]
    UseCases --> Ports[Repository and transaction contracts]
    SQL[PostgreSQL adapter] -. implements .-> Ports
    SQL --> Runtime[Runtime connection pool]
    Runtime --> DB[(PostgreSQL)]
    Migrate[Prisma migration deploy] --> Direct[Direct migration connection]
    Direct --> DB
    Memory[Phase 1 in-memory engine] --> Rules
```

```mermaid
sequenceDiagram
    participant A as Booking use case
    participant P as PostgreSQL transaction
    A->>P: Begin READ COMMITTED
    opt Cancellation
        A->>P: Read booking reference
    end
    A->>P: Lock event row
    opt Cancellation
        A->>P: Lock and recheck booking row
    end
    A->>A: Evaluate shared domain rules
    A->>P: Write seats and booking
    alt Both writes succeed
        A->>P: Commit and release
    else A rule or write fails
        A->>P: Roll back and release or discard connection
    end
```

```mermaid
erDiagram
    USERS ||--o{ BOOKINGS : owns
    EVENTS ||--o{ BOOKINGS : records
    USERS {
        uuid id PK
        text email
    }
    EVENTS {
        uuid id PK
        text code_key
        bigint price
        bigint seats
        timestamptz deleted_at
    }
    BOOKINGS {
        uuid id PK
        uuid user_id FK
        uuid event_id FK
        bigint tickets
        bigint total_price
        text status
    }
```

## Phase 3 security boundary

The HTTP composition root supplies a PostgreSQL account repository, Argon2id password adapter, and JWT signer and verifier to the authentication service. Public registration creates USER accounts. Admin provisioning is an operator command using the direct role. Verified subjects resolve to persisted accounts before controllers call the existing actor-scoped booking use cases. JWTs carry identity and timing claims. The database remains the authority for roles, so a role change applies without waiting for token expiry.

A separate compatibility fixture in the benchmark directory preserves historical Phase 2 workloads and regression coverage. The server entry point composes only the authenticated API. No booking transaction SQL or lock ordering changed.

The runtime HTTP factory requires authentication wiring at construction and always mounts the authentication middleware before its event and booking routes. The historical Phase 2 fixture assembles the shared routes separately in the benchmark directory. This preserves a comparable control while preventing the runtime factory from accepting an unauthenticated mode.

```mermaid
flowchart LR
    Client[Bearer token] --> Guard[JWT verification]
    Guard --> Accounts[Current PostgreSQL actor and role]
    Accounts --> RBAC[Route permissions]
    RBAC --> Services[Event and booking use cases]
    Services --> Rules[Domain ownership and inventory rules]
```

[Phase 4 concurrency analysis](phases/4/PHASE4-CONCURRENCY.md) records the multi-instance baseline, lock ordering and pool-sizing decision.

## Phase 4 concurrency across API processes

```mermaid
flowchart LR
    Clients[Authenticated clients] --> A[API process A]
    Clients --> B[API process B]
    A --> P1[Pool A]
    B --> P2[Pool B]
    P1 --> DB[(PostgreSQL)]
    P2 --> DB
    DB --> Row[Shared event-row lock]
    Row --> Tx[Inventory and booking committed together]
```

Independent API processes contend on PostgreSQL event rows. All inventory mutations lock the event first. Cancellation then locks and revalidates the booking before restoring seats. The transaction adapter releases its client after commit or rollback and discards broken connections. Database-deadlock victims surface as a sanitized temporary error without automatic replay. [Engineering review and decision record](phases/4/PHASE4-REVIEW.md)

## Decision record — browser state and booking authority

React Router owns navigation and shareable filters. TanStack Query owns server projections and cancels superseded reads. Forms own their transient inputs. The session provider resolves identity through the API and clears private query data at logout or expiry. The shared HTTP adapter translates transport errors. Feature modules render results and collect intent. The server checks role, ownership, price and inventory inside the existing application and transaction boundaries. This preserves substitutable repository adapters and keeps database code out of the SPA.

The common sign-in path loads with the shell. Attendee discovery, detail, bookings and administration retain lazy route boundaries. Booking mutations suppress duplicate submissions and reconcile uncertain responses through history. After reload, protected screens wait for the server to verify the HttpOnly session cookie and return the current role. The frontend then uses the restored short-lived bearer token in memory. Session restore does not renew the JWT.

## Phase 6 decision record

Retain the existing repository query and transaction boundaries at the measured checkpoint. Evaluate a literal-substring indexing candidate using equivalent plans, timings and write costs before adding a migration. [Evidence and trade-offs](phases/6/PHASE6-REVIEW.md)

## Phase 7 decision record

PostgreSQL remains the inventory authority for all API instances. The dependency flow below is the deployed architecture. [Caching decision](phases/7/PHASE7-REVIEW.md)

```mermaid
flowchart LR
  Browser[Browser query state] --> API[Authenticated Express API]
  API --> UseCases[Application services]
  UseCases --> Repo[PostgreSQL adapter]
  Repo --> PG[(PostgreSQL)]
```

## Managed catalog cache experiment

Keep Redis disabled by default. On the 32-event staging fixture, repeated filtered reads halved SQL and improved p95 by 62.6%. Diverse searches saved no SQL and lost 43.3% throughput. Authentication still reads PostgreSQL on every request. Inventory checks and mutations stay inside PostgreSQL transactions. [Measurements](phases/7/PHASE7-MANAGED-RESULTS.md) · [Adapter and consistency model](phases/7/PHASE7-UPSTASH-EXPERIMENT.md)

## Phase 8 replica boundary

```mermaid
flowchart LR
  Client --> Gateway[Nginx on loopback]
  Gateway --> Workers[1 to 8 interchangeable Express workers]
  Workers -->|JWT role, catalog, inventory and replay| DB[(PostgreSQL)]
  Workers -->|Register and login limits| Bridge[Local Redis HTTP bridge]
  Bridge --> Redis[(Redis)]
```

The server composition root owns health, admission, proxy trust, shared counter injection and drain. Application services own booking replay under the existing event lock. The booking primary key is the durable receipt. The domain has no dependency on the gateway or Redis. See the [decisions and limitations](phases/8/PHASE8-SCALING.md).

### Purchase and replay across replicas

```mermaid
sequenceDiagram
  participant B as Browser
  participant G as Nginx
  participant A as API worker
  participant P as PostgreSQL
  B->>G: Book with bearer token and unique key
  G->>A: Forward once
  A->>P: Verify current actor role
  A->>P: Begin transaction and lock event
  A->>P: Find receipt for actor, event and key
  alt Existing matching purchase
    P-->>A: Return stored booking
  else New purchase
    A->>P: Validate inventory, update seats and insert receipt
  end
  A->>P: Commit or roll back on failure
  A-->>B: Return receipt or error through gateway
```

Every worker follows the same sequence. A transport replay can reach a different worker. The event lock serializes the lookup and the write. Authentication counters stay outside the booking path. [Phase 8 ADRs, boundaries and failure review](phases/8/PHASE8-REVIEW.md)
