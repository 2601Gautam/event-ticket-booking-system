# REST API

## Run locally

Follow [PostgreSQL setup](POSTGRESQL.md). Apply the Prisma migrations with `npm run db:migrate`. Set `JWT_SIGNING_KEY` to a cryptographically random base64url value of at least 32 decoded bytes. Generate it in your local secret store. Keep it out of Git, command arguments, reports, and application logs. Start the loopback server with `npm start` and optionally set `API_PORT` or a comma-separated `CORS_ORIGINS` allowlist.

Use `POST /api/auth/register` for a customer account. For an administrator, run `npm run auth:provision-admin` with `DIRECT_URL`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` supplied through the operator environment. It creates a new account and refuses an existing email. Clear the provisioning password from that environment after use. Never supply the operator URL or provisioning password to the runtime service. Phase 2 fixture users keep booking history and cannot log in without credential enrollment.

## Authentication and authorization

| Route | Input | Success |
|---|---|---|
| `POST /api/auth/register` | JSON `email` and `password` | `201` with public account fields |
| `POST /api/auth/login` | JSON `email` and `password` | `200` with `accessToken`, `tokenType`, and `expiresIn` |
| `POST /api/auth/forgot-password` | JSON `email` | `202` with the same generic message for any well-formed address |
| `POST /api/auth/reset-password` | JSON `email`, six-digit string `code`, new `password` | `204` without a token or cookie |

Use the [Brevo setup](DEPLOYMENT.md#account-email-and-password-recovery) to enable recovery. Both endpoints return `503 RESET_UNAVAILABLE` when mail is disabled. All four authentication forms require a JSON body and reject unexpected keys. Never place codes or passwords in a URL. A successful password change requires a fresh sign-in.

The API uses a random six-digit code with a 10-minute lifetime and a one-minute resend cooldown. An eligible resend supersedes the previous code. Five incorrect attempts exhaust a code. Invalid, expired, used and exhausted codes share a generic `400` response. Only a keyed digest is saved. A conditional PostgreSQL update consumes the code, writes the Argon2id password hash and increments the account session version together. Old bearer tokens and browser sessions then fail authorization. User roles and booking history stay intact.

Emails are trimmed, lowercased and unique. Registration, password recovery and admin provisioning require at least 8 Unicode code points excluding outer whitespace, including an uppercase letter and a punctuation mark or symbol, with a maximum of 256 UTF-8 bytes including spaces. The application rejects null characters, simple repetitions, sequences, selected common phrases and predictable email variants. It preserves the original password for hashing. This local check does not query a breach database. Sign-in accepts 8 or more UTF-16 units and does not enforce the new composition rules on existing accounts. Login uses one generic error for unknown accounts and incorrect passwords. Duplicate registration returns `409`. This makes registration email availability observable, subject to rate limits.

Send access tokens via `Authorization: Bearer <token>` over HTTPS outside loopback. Tokens expire after 15 minutes. Signature, algorithm, issuer, audience, issue time, expiry and subject are checked. Authorization loads the current database role on each protected request. Replacing the signing key invalidates previously issued tokens. There is no refresh endpoint. Keep access tokens in client memory and exclude authorization headers and password bodies from proxy logs.

Every event and booking route requires authentication. Both roles can browse, search, book and access their own booking history. Only ADMIN can create, edit, archive and add seats. Only the original owner can cancel a booking, including when the caller is ADMIN. `401` denotes missing or invalid authentication and `403` denotes insufficient privileges or an ownership failure.

The server sends security headers and allows only configured cross-origin clients. Registration, login and both recovery routes share a limit of 10 requests per source IP per 15 minutes and 60 total per minute. Login also limits failed attempts to five per normalized account per 15 minutes. Excess attempts return `429` with `Retry-After`. By default counters are process-local and reset on restart. In shared mode these limits span all replicas. A failed counter check returns 503 on these four routes. Ordinary protected endpoints still verify JWTs and database roles. Forwarded addresses are ignored by default. Only configure `TRUSTED_PROXY_IP` for a single ingress that replaces client forwarding headers. See the [replica configuration](phases/8/PHASE8-SCALING.md).

The running server adds `X-Request-Id` and `X-Instance-Id`. Public `GET /livez` tests process liveness. `GET /readyz` checks admission and a PostgreSQL probe. A draining or saturated worker returns 503 with `Retry-After: 1` for new work. Pool checkout deadlines return 503 with `DATABASE_BUSY`.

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
- `401` for missing or invalid authentication and rejected login credentials.
- `403` for insufficient role, disallowed origin or cancellation by another actor.
- `404` for missing resources or routes.
- `409` for duplicate codes, insufficient seats, started events, repeat cancellation, or deletion blocked by confirmed bookings.
- `413` for bodies above the JSON limit and `415` for unsupported request media or encoding.
- `503` with `DATABASE_UNAVAILABLE` for database connectivity failures or `DATABASE_BUSY` for database timeouts and rolled-back deadlocks.
- `429` for excessive authentication requests.
- `500` for other unexpected errors. Server logs retain the diagnostic detail.

Run `npm run test:postgres` against a dedicated PostgreSQL test instance. The suite uses Supertest for HTTP calls and disposes of each case's isolated database.

## Regression and release checks

Run the complete Docker-isolated suite before changing a route contract. The [test report](phases/2/PHASE2-TEST-REPORT.md) covers all nine routes, inventory and rollback, ownership, pagination, request limits, database outages and timeouts, and persistence across API restarts. Compare workload performance with the separate [Phase 2 benchmark](phases/2/PHASE2-PERFORMANCE.md). Those reports describe the Phase 2 checkpoints. Phase 3 exercises the authenticated runtime separately. For its results, see the [test report](phases/3/PHASE3-TEST-REPORT.md) and [staging smoke procedure](STAGING.md).

The React client generates a fresh UUID for each submission and blocks a second submission after an ambiguous response. For `POST /api/events/:id/book`, send an optional `Idempotency-Key` of 1 to 128 ASCII letters, digits, underscores or hyphens. Generate a fresh random UUID per purchase intent and reuse it only for the same actor, event and payload. A successful retry returns 201 and the existing booking with its current status, even if later cancelled. Changing the quantity or supplying a different expected price returns 409 `IDEMPOTENCY_CONFLICT`. A rolled-back attempt consumes no key. Without a key, requests are independent purchases. After an ambiguous unkeyed response, reconcile booking history before retrying. Duplicate cancellation cannot restore seats twice.

When [booking email](DEPLOYMENT.md#booking-confirmation-emails) is enabled, the API attempts delivery to the buyer's account address after a new purchase commits. The request body accepts no recipient override. A replay, failed purchase or cancellation never triggers another confirmation. HTTP 201 confirms the purchase only. Email delivery is asynchronous and best effort.

## Phase 5 frontend contracts

- Protected `GET /api/auth/me` returns the current actor's public `id`, `email`, and `role`.
- Protected `GET /api/events/:id` returns an active event by UUID. Archived or unknown IDs return 404. Started events can be read, but cannot be booked.
- `GET /api/bookings/me?include=event` adds an owner-scoped event projection with `name`, `startsAt`, and `archived`. For non-archived events it also returns `imageUrl` or `hasImageFile` when available. Uploaded bytes stay on the authenticated image route. The existing response remains the default.
- Booking requests may supply the displayed integer `expectedUnitPrice`. The server compares it while holding the event lock and returns `409 PRICE_CHANGED` before any write if it differs.

The SPA uses bearer authorization for protected application requests. It opts into a browser session with persistSession set to true on POST /api/auth/login. The optional, host-only HttpOnly cookie is scoped to /api/auth. The browser sends it on the JSON POST requests /api/auth/session and /api/auth/logout. Session restore returns the currently verified actor, the existing bearer token and its remaining lifetime. Logout clears the cookie. Existing login clients that omit persistSession receive the same bearer response without a cookie.

Allow only the exact deployed frontend HTTPS origin in CORS_ORIGINS. Credentialed CORS is enabled only for login, restore and logout on allowed origins. Render uses a Secure, partitioned cookie for cross-site deployments. Hosting the frontend and API on the same site can improve compatibility with browsers that block cross-site cookies.

A rejected protected request clears the in-memory session and query cache. An ambiguous purchase requires checking My bookings before initiating another purchase.

[Phase 6 compatibility review](phases/6/PHASE6-REVIEW.md). Collection paging retains the existing limit, offset, nextOffset and stable timestamp-plus-ID ordering.

### Optional event artwork

Administrators may supply imageUrl on event creation and updates. Use a public HTTPS image URL without embedded credentials. Omit it on an update to retain the current image, or send null to remove it. Older events can continue without artwork. The browser loads images directly and shows a placeholder when an event has no usable artwork.

### Image file uploads

The admin form accepts one JPEG, PNG, or WebP file up to 10 MB. The browser resizes and re-encodes the file to a JPEG of at most 256 KiB. An admin client can submit that JPEG as Base64 in imageUpload with Content-Type application/vnd.house-list.event-with-image+json on event create or edit. Omit imageUpload and imageUrl to preserve the current image. Send imageUrl as null to clear it. A supplied imageUrl replaces a file.

Event responses include hasImageFile when an uploaded image exists. Authenticated clients can retrieve the JPEG at GET /api/events/:id/image for an active event. Event lists and details do not embed the file bytes.
