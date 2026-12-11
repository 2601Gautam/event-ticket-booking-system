# Phase 2 REST API

## Run locally

Follow [PostgreSQL setup](POSTGRESQL.md), including `npm ci` and `npm run db:migrate`. Provision a development user in the local database:

```sql
INSERT INTO users (id, email)
VALUES ('20000000-0000-4000-8000-000000000001', 'dev@example.test');
```

Set `API_ACTOR_ID` to that UUID and optionally set `API_PORT` in `.env`. Run `npm start`. The server listens on `127.0.0.1:3000` by default and refuses to start with `NODE_ENV=production`. On SIGINT or SIGTERM, the server stops accepting connections, drains active HTTP requests, and closes its connection pool.

The server uses the configured actor for purchase, history and cancellation. There are no request fields, headers or query parameters that select an actor or assign administrator privileges. Integration tests construct separate application instances with known fixture actors. Local management routes are available to the local caller until Phase 3 introduces authentication and admin authorization.

## Endpoints

| Method and path | Input | Success |
|---|---|---|
| `POST /api/events` | Event details and initial seats | `201` with event |
| `GET /api/events` | Optional pagination | `200` with upcoming events |
| `GET /api/events/search` | Optional search filters and pagination | `200` with matching upcoming events |
| `PUT /api/events/:id` | One or more event details | `200` with updated event |
| `DELETE /api/events/:id` | Event UUID | `204` with no body |
| `POST /api/events/:id/add-seats` | `{"seats":2}` | `200` with updated event |
| `POST /api/events/:id/book` | `{"tickets":2}` | `201` with booking |
| `GET /api/bookings/me` | Optional pagination | `200` with the actor's history |
| `POST /api/bookings/:id/cancel` | Booking UUID and optional empty JSON object | `200` with cancelled booking |

Send JSON with `Content-Type: application/json`. The limit is 16 KiB. Event creation requires `code`, `name`, `venue`, `category`, `startsAt`, `price`, and `seats`. Text fields accept up to 200 characters. Dates require ISO 8601 seconds and an explicit UTC offset or `Z`, with up to three fractional-second digits. Numeric amounts are safe integers, and prices and booking totals use minor currency units. The edit endpoint accepts partial details and the inventory endpoint controls seat changes.

Search accepts `name`, `venue`, `category`, `from`, `to`, `minPrice`, and `maxPrice`, each once. All supplied filters must match. Name and venue use case-insensitive literal substring matching, category uses case-insensitive equality, and range bounds are inclusive. Timestamps in responses use UTC. Bookings preserve the purchase total and booking time after event edits and cancellation.

## Collection pagination

All three list routes accept optional `limit` from 1 to 100 and a nonnegative integer `offset`. Defaults are 100 and 0. Collection responses retain the `data` array and include `page.nextOffset`, which is `null` when there is no next page. Offsets apply after filtering. Requests may observe changes made between pages.

## Response format

Success bodies wrap the record or array in `data`. Errors return:

```json
{"error":{"code":"INSUFFICIENT_SEATS","message":"Insufficient seats"}}
```

- `400` for malformed JSON, invalid fields, IDs, or search parameters.
- `403` for cancellation by another actor.
- `404` for missing resources or routes.
- `409` for duplicate codes, insufficient seats, started events, repeat cancellation, or deletion blocked by confirmed bookings.
- `413` for bodies above the JSON limit and `415` for unsupported request media or encoding.
- `503` with `DATABASE_UNAVAILABLE` for database connectivity failures or `DATABASE_BUSY` for database statement and lock timeouts.
- `500` for other unexpected errors. Server logs retain the diagnostic detail.

Run `npm run test:postgres` against a dedicated PostgreSQL test instance. The suite uses Supertest for HTTP calls and disposes of each case's isolated database.

## Phase 2 review checks

Run the complete Docker-isolated suite before changing a route contract. The [test report](PHASE2-TEST-REPORT.md) covers all nine routes, inventory and rollback, ownership, pagination, request limits, database outages and timeouts, and persistence across API restarts. Compare workload performance with the separate [Phase 2 benchmark](PHASE2-PERFORMANCE.md). The local API remains the development entry point until authentication and authorization are in place.
