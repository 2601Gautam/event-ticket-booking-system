# Neon staging verification

On December 11, 2026, the Phase 3 cloud smoke passed against the configured Neon staging endpoint. The runner confirmed first that both staging URLs matched each other and that neither resolved to the configured production endpoint family. Production connection strings served only as local comparison inputs. The runner opened connections only to staging.

## Reproduce

Supply the production pooled and direct URLs as `DATABASE_URL` and `DIRECT_URL` for comparison. Supply the separate Neon staging pooled and direct URLs as `STAGING_DATABASE_URL` and `STAGING_DIRECT_URL`. Keep all four in an ignored environment file or secret store. Run from the repository root:

    node --env-file=.env scripts/staging-smoke.mjs

The guard requires matched pooled and direct endpoints, distinct production and staging endpoint families, TLS, and no query options that could redirect connections. Production mode is rejected. The direct staging role must have migration, role-management, and fixture-cleanup privileges. Prisma receives only staging URLs when invoked. Local integration tests and benchmarks retain their separate loopback-only guards.

## Observed results

- Direct and pooled staging connectivity passed. The configured staging connection strings currently share a database role. The smoke used a temporary staging runtime role instead and verified that it could register and book, with no schema creation, role insertion or update, or hard booking deletion privileges.
- Prisma deployed the shared migrations. The history contained the initial schema and Phase 3 authentication migration. Catalog inspection verified primary keys, restrictive booking foreign keys, required fields, seat and monetary bounds, status and role checks, timezone-aware timestamps, active event-code uniqueness, case-insensitive email uniqueness, and the expected read indexes.
- Synthetic registration, duplicate rejection, invalid login rejection, JWT issuance and rejection of missing or altered tokens passed. Customer and administrator event permissions, listing, searching, booking, private history, owner-only cancellation, repeat-cancellation rejection, inventory restoration, and archival with retained history all passed.
- The synthetic records and temporary role were removed. The migration history and schema changes remain on staging.

The configured staging pooled login remains suitable for connectivity checks. Before running a persistent staging application, configure a separate least-privilege runtime login as described in [PostgreSQL deployment](POSTGRESQL.md). This smoke sent HTTP requests to a local app using Neon staging for database operations. It did not measure deployment latency or benchmark throughput.

## Phase 3 review checkpoint

The release smoke reruns the same staging guard and uses a temporary least-privilege login. The deployed application still needs its separate persistent runtime role and production release configuration. The smoke does not change production.

The review rerun passed both staging connections, migration history and constraints, runtime privilege checks, authenticated operations, and cleanup. The script established endpoint separation before connecting. Production remained untouched.
