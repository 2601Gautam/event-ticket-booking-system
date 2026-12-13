# House List implementation

## Local setup

1. Install Node 24+, then run `npm ci` from the repository root and `npm --prefix frontend ci`.
2. Follow the database, migration and JWT setup in POSTGRESQL.md and API.md. Run `npm start` at the repository root.
3. Run `npm --prefix frontend run dev` and open the Vite URL printed in the terminal. The development proxy forwards same-origin API requests to loopback port 3000 by default.
4. Register for attendee access. Provision a separate administrator through the documented backend operator command.

The React package contains route composition and in-memory session management in `src/app`, feature modules in `src/features`, and reusable controls, formatting and HTTP error handling in `src/shared`. TanStack Query handles cancellable reads, paged collections and post-mutation invalidation. React Router loads each feature on demand. Tailwind and shared CSS tokens implement the warm paper, charcoal and vermilion palette. Local Instrument Serif and Inter assets come from Fontsource under their bundled licenses. The decorative image is delivered in two WebP sizes. See [asset provenance](../../../frontend/ASSETS.md).

## Contract and security decisions

Protected `GET /api/auth/me` exposes current role and public identity without credentials. Protected `GET /api/events/:id` returns one active event, even after it starts, so the app can explain why booking is closed. `GET /api/bookings/me?include=event` adds the current event name, start instant and archival flag in a single owner-scoped join. Ordinary history responses retain their earlier shape. The historical booking price comes from the booking record. Event metadata in the joined projection is current, including archived records.

The booking request may supply `expectedUnitPrice` in minor units. PostgreSQL still arbitrates seats, ownership, time and price. The price check occurs inside the existing event lock and returns `409 PRICE_CHANGED` before any seat write. Old clients may omit the price. Mutations do not retry or update inventory optimistically. Pending submissions are guarded, and ambiguous write responses instruct users to check persisted state before retrying. Booking and seat-addition requests still lack server-side idempotency keys.

The SPA holds its bearer token in memory and restores it on reload through a path-scoped HttpOnly cookie. Restore verifies the JWT and current actor against the API and respects the existing 15-minute JWT lifetime. Logout clears the cookie, and logout and expiry clear the in-memory session and query cache. UI route protection uses verified current identity, and the server independently enforces RBAC and ownership on every applicable request. The admin dashboard deliberately lists upcoming events, because the existing collection contract has that scope. The frontend uses a configurable single, two-decimal ISO currency, default INR, and labels event times in the browser timezone. Admin edits accept explicit ISO 8601 offsets. There is no payment, seat map, analytics dashboard or refresh endpoint.

## Deployment preparation

Use separate Vercel and Render environments for staging and production. The Vercel project root is `frontend`, with `npm ci`, `npm run build` and `dist` as output. Set each Vercel environment's `VITE_API_URL` to its matching Render HTTPS origin and set `VITE_CURRENCY` explicitly. Only public configuration uses Vite's prefix. Redeploy after changing a build-time variable. The Vercel configuration preserves direct SPA links.

On Render use repository root, Node 24, build command `npm ci` and start command `npm start`. Render's `RENDER=true` and `PORT` enable public-interface binding only with an exact HTTPS `CORS_ORIGINS` allowlist. Verify the actual origins after creating both environments. The local default remains loopback. Give the Render runtime only the pooled Neon runtime URL, `PG_CONNECTION_MODE=transaction-pooler` and its environment-specific JWT signing key. Apply migrations from a separate authorized job using the matching direct migration URL. Use distinct Neon branches and runtime credentials. Keep secrets out of Vercel, Git and logs. No public service was deployed or provisioned in this implementation pass.

The guarded Neon staging read-only probe passed on the pooled and direct paths. The full staging smoke stopped at the initial connection/capability preflight before applying migrations or creating test records. The browser journeys executed against the real Express API and disposable local PostgreSQL. Production was outside both probes.

## Verification and visual review

Run backend regressions with a dedicated loopback `PG_TEST_ADMIN_URL` and `node --test --test-concurrency=4 'tests/**/*.test.mjs' '*.test.mjs'`. Run `npm --prefix frontend test` and `npm --prefix frontend run build`. For browser verification install Chromium with Playwright or set `PLAYWRIGHT_CHANNEL=msedge` to use installed Edge. Run `npm --prefix frontend run e2e` with the same dedicated local PostgreSQL test URL.

The implementation followed frontend-skill's editorial hierarchy and Impeccable's craft-floor and critique checks. The published UI/UX Pro Max guidance informed token contrast, touch targets, visible labels, reduced-motion behavior and image sizing. The screenshot critique was performed inline. It removed the empty second section from the one-event mobile state, replaced the large editorial admin heading with compact sans typography and enlarged table action targets. Playwright asserts the discovery page has no horizontal overflow at 390, 768 and 1440 px. Browser automation here covered the Chromium family. It is not a cross-engine or screen-reader certification.

The final run passed 83 backend tests with no skips, 3 frontend unit tests, and 3 browser journeys at the required widths. The browser checks also exercised admin archival and price-change rejection with inventory unchanged. Backend type checking and the frontend production build passed.

For staging, set Render DATABASE_URL to the staging runtime pooler URL and JWT_SIGNING_KEY to an independent key. Use a separate migration job with DIRECT_URL and run `npm ci` and `npm run db:migrate`. Configure Vercel with the resulting Render origin, allow the exact staging Vercel origin on Render, then verify sign-in, attendee browsing and an administrator-created synthetic event. Repeat the configuration with distinct production origins and roles after release approval. See [final test and performance results](PHASE5-RELEASE.md).

Event artwork uses an optional public HTTPS image link in the admin form. Apply the event image migration with npm run db:migrate against the intended database before restarting the updated API. The migration adds one nullable column and leaves existing event records valid.

Image file uploads require the event_image_file migration in addition to the earlier image_url migration. Uploaded images are bounded JPEG bytes stored in PostgreSQL. Apply the migrations on the intended staging or production branch before starting the updated API. No external media service is required.

The optional staging catalog cache is documented in [the managed experiment](../7/PHASE7-UPSTASH-EXPERIMENT.md).
