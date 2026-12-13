# Phase 8 deployment and rollback

## Choose the environment

| Environment | API and database | Authentication limits | Catalog cache |
|---|---|---|---|
| Standard local | Loopback API and local PostgreSQL | Memory, one process | Off |
| Multi-worker lab | Loopback Nginx, private Express replicas, disposable PostgreSQL | Local Redis through the private HTTP bridge | Off |
| Hosted staging, when authorized | Separate Render service and Neon staging endpoint | Memory for one process or explicitly isolated staging Redis | Off by default |
| Hosted production target | One Render service and a separate Neon endpoint | Memory for one process | Off |

Only the local paths were exercised in Phase 8. The multi-worker lab is not a deployment manifest for Render. Do not deploy the test overlay, metric port, driver or disposable database. No public service was created. The local checks used real Redis and PostgreSQL.

## Run locally

For the normal app, follow [README](../README.md#run-the-backend-locally). For a separate load-balanced API, install Docker Compose and Node 24. From the repository root in PowerShell, run the following in a fresh shell.

```powershell
node infra/scale/setup.mjs
$env:SCALE_REPLICAS='4'
docker compose --env-file infra/scale/.env.local -f infra/scale/compose.yaml up -d --build --wait
Invoke-WebRequest http://127.0.0.1:18088/livez
Invoke-WebRequest http://127.0.0.1:18088/readyz
$env:LOCAL_API_TARGET='http://127.0.0.1:18088'
npm --prefix frontend ci
npm --prefix frontend run dev
```

Setup refuses to overwrite previously generated credentials. Skip setup when the ignored lab file already exists. Leave VITE_API_URL empty for the Vite proxy. Use a fresh browser session and synthetic records. The lab is empty at startup and has no default administrator. Use the [benchmark instructions](../benchmarks/scale8/README.md) only with a fresh lab and no manual traffic. Teardown destroys lab data.

```powershell
docker compose --env-file infra/scale/.env.local -f infra/scale/compose.yaml down
```

## Hosted single-worker checklist

Use **one** deployment route. The [Blueprint](../render.yaml) describes one native Node web service. Alternatively enter the settings below manually. Creating both could exhaust shared hours. No cloud deployment or account balance has been verified here.

### Budget gate before connecting Git

Check current plan, usage, pending deploys, other projects and billing controls in each dashboard. Stop if any service requires a paid plan, payment method for overages or unverified quota. No keep-alive jobs, paid disks, background workers, preview services or autoscaling. Check any existing AWS instance, volume and IP separately. Archiving a workflow does not stop AWS billing.

| Provider | Published allowances checked 13 December 2026 | Release guard |
|---|---|---|
| [Render Free](https://render.com/docs/free) on Hobby | [0.1 CPU and 512 MB](https://render.com/docs/compute-plans), 750 workspace hours/month, [5 GB bandwidth](https://render.com/docs/outbound-bandwidth), [500 starter build minutes](https://render.com/docs/build-pipeline) | Use a free workspace without a payment method. Render can bill bandwidth overages with a linked payment method. Without one, expect suspension or blocked builds at limits. A 31-day month can consume 744 hours for one always-active worker. |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby) | 100 GB fast data transfer and 1 million CDN requests | [Personal or non-commercial use only](https://vercel.com/legal/terms). Stop before commercial ticket sales. |
| [Neon Free](https://neon.com/pricing) | 100 CU-hours/month, 1 GB storage and 5 GB egress per project | Keep scale-to-zero. Include uploaded posters, database branches and image reads in the budget. |
| [Upstash Free](https://upstash.com/pricing/redis) | 250 MB, 500,000 commands/month, 10 GB bandwidth | No credentials or commands needed here. Keep the existing optional experiments isolated. |
| [GitHub Actions Free](https://docs.github.com/en/billing/concepts/product-billing/github-actions) | Standard public runners free, private Free accounts include 2,000 minutes/month | Use standard Linux, block excess spending in billing, avoid paid runners and artifact uploads. |
| [Brevo Free](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) | 300 sends/day shared | Leave off until the sender, free balance and account limits are verified. |

These are published limits, not remaining balances. Check usage after releases and suspend traffic well before exhaustion. Frontend image downloads can consume API bandwidth even when the static bundle is hosted separately.

### Release order

1. Review and merge the complete code into main. Require the GitHub Actions **regression** check on main where available. [CI](../.github/workflows/ci.yml) runs type checking, backend tests with disposable PostgreSQL, frontend tests and the Vite build. It receives no hosted secrets. The provider Git integrations handle deployment. An initial service creation or manual release can bypass subsequent automatic gates, so verify the exact commit first.
2. Migrate from a clean checkout of the release with Node 24.16.0 and no local .env. Check Neon project, branch, database and roles privately. The runtime hostname must match the direct endpoint after removing the -pooler suffix. Staging and production endpoints must differ. Confirm recoverability and review pending SQL on staging first. Supply only DIRECT_URL from a secure operator session using the direct TLS migration role. Run `npm ci`, `npx --no-install prisma migrate status`, inspect pending migrations, then `npm run db:migrate` and repeat status. Stop on failed or divergent history. Verify [runtime grants including password recovery](POSTGRESQL.md) and fresh pooled connections with role limits of 2 seconds lock, 5 seconds statement and 10 seconds idle in transaction. Clear DIRECT_URL afterwards. No new migration is needed for Render. Never reset, seed or run migrations in a web startup, PR or production build.
3. Reserve the exact Vercel project origin before configuring CORS. Import the GitHub repository in Vercel under Hobby, branch main, root `frontend`, Vite, Node 24.x, install `npm ci`, build `npm run build`, output `dist`. Enable **Include source files outside of the Root Directory** for the shared password policy. Set Production `VITE_API_URL` to the HTTPS Render origin without trailing slash or /api and `VITE_CURRENCY=INR`. Rebuild when the origin changes. Do not point preview builds at production. Publish only after backend verification.
4. In Render select **New > Web Service > Git Provider** and the repository. Use the settings below. Alternatively use **New > Blueprint** on reviewed main and inspect the resource preview for exactly one Free service before applying. With a Blueprint provide the three prompted settings and check optional email variables separately. Never upload the local .env.
5. Check logs, verify the exact release and run the bounded smoke procedure below. For a schema change that is incompatible with the old process, pause automatic deploys and plan a compatible expansion first. For rollback select the previous compatible release on Render and Vercel, pause automatic redeployment and verify readiness. Never restore inventory by replaying requests.

### Render dashboard

| Setting | Value |
|---|---|
| Name, runtime, region | house-list-api if available, Node, Singapore for a nearby Asian Neon endpoint. Check actual database region first. |
| Branch, root | main, leave Root Directory blank |
| Instance | Free, one worker, no disk |
| Build Command | `npm ci --omit=dev --no-audit --no-fund` |
| Start Command | `npm start` runs TypeScript directly in Node 24 |
| Pre-Deploy Command | Leave blank |
| Health Check Path | `/livez` |
| Auto-Deploy | [After CI Checks Pass](https://render.com/docs/deploys) once the budget gate and migration check pass. Otherwise Off. |

| Environment variable | Value |
|---|---|
| NODE_VERSION / NODE_ENV | `24.16.0` / `production` |
| APP_ENV | `production` or `staging` for an isolated release |
| NODE_OPTIONS / UV_THREADPOOL_SIZE | `--max-old-space-size=192` / `2` |
| DATABASE_URL | Private Neon pooled runtime connection, for example `postgresql://ROLE:ENCODED_PASSWORD@ep-EXAMPLE-pooler.REGION.aws.neon.tech/DB?sslmode=verify-full`. Use the actual DNS name, URL-encoded credentials and a least-privilege role. Only sslmode and optional channel_binding are accepted. |
| PG_CONNECTION_MODE / PG_POOL_MAX | `transaction-pooler` / `4` (lower to 1-3 if needed). Allow eight connections during replacement plus operator headroom. |
| JWT_SIGNING_KEY | Generate 32 or more random bytes with a secure generator, encode as unpadded base64url, keep private and unique per environment. Rotation invalidates sessions. |
| CORS_ORIGINS | Exact HTTPS Vercel origin, e.g. `https://house-list.vercel.app` only if owned. Comma-separated for additional trusted origins. No path, slash or wildcard. |
| AUTH_LIMIT_MODE / EVENT_CACHE_ENABLED | `memory` / `false` |
| BOOKING_EMAIL_ENABLED | `false` disables mail and OTP recovery. For full functionality enable `true` with BREVO_API_KEY, BOOKING_EMAIL_FROM and BOOKING_EMAIL_CURRENCY=INR. Require BOOKING_EMAIL_TEST_RECIPIENT on staging. Omit it for general production delivery. See below. |

Render supplies RENDER=true and PORT. The server binds 0.0.0.0 on that port. Leave API_PORT, INTERNAL_CONTAINER, TRUSTED_PROXY_IP, test/admin URLs, DIRECT_URL, Redis credentials and scaling lab variables unset. Never send secrets to Vite. Keep Express proxy trust disabled until a single verified ingress IP and header sanitization are confirmed. Then only that IP can be assigned to TRUSTED_PROXY_IP. [Proxy trust](https://expressjs.com/en/guide/behind-proxies.html) affects rate limits. With the conservative default multiple clients may share a 10-attempt/15-minute bucket and counters reset on restart. HTTPS session cookies are Secure, HttpOnly, SameSite=None and partitioned. Check browser cookie policies on reload.

The worker admits 16 concurrent requests and limits V8 old space and native thread concurrency without changing password strength. These are initial safeguards, not an RSS guarantee. Observe process memory and 503s before raising limits. PostgreSQL stores users, reset state, events, images, inventory and bookings. Bundled assets are read-only and logs go to stdout. No writable application disk is required. On SIGTERM the worker enters drain mode, closes HTTP and releases its pool.

### Single-instance hosted measurements

After 15 minutes without inbound traffic Render Free can suspend. Allow the first request time to start. Routine /livez checks avoid waking Neon. Use /readyz once to verify PostgreSQL. If readiness fails, inspect startup and role configuration. Retry reads deliberately and preserve booking idempotency keys on unknown outcomes. Never schedule a warming ping.

After verifying the release and quota headroom, run once from the repository root with Node 24. Replace both origins with owned values.

```powershell
$env:RENDER_SMOKE_URL = 'https://YOUR-SERVICE.onrender.com'
$env:FRONTEND_ORIGIN = 'https://YOUR-PROJECT.vercel.app'
$env:RENDER_SMOKE_APPROVED = 'yes'
node scripts/render-smoke.mjs
Remove-Item Env:RENDER_SMOKE_APPROVED
```

The script stops on unexpected responses. It checks first liveness, database readiness, anonymous denial, login preflight and three warm liveness reads. Record JSON under qa/render-single with commit, client region, UTC time and sleep evidence. Only call the first measurement cold when logs confirm wake-up. These timings measure the network and health route, not booking throughput. Keep them separate from [local scaling](../benchmarks/scale8/README.md). No hosted timings are available yet. On isolated staging only, additionally check synthetic registration, login, reload, role denial, one purchase and cancellation with inventory restored. Do not load test production.

## Capacity changes and rollback

Size the pool for all simultaneous processes, including rolling replacements. Configure both REPLICA_COUNT and PG_TOTAL_BUDGET, then omit PG_POOL_MAX or keep it at or below the integer share. The lab uses 16 total. Do not copy that allowance to Neon without measuring actual headroom. See [staging guards](STAGING.md) and the [shared-counter isolation requirements](phases/8/PHASE8-SCALING.md#free-service-boundary).

Drain a retiring worker before removing it. Verify readiness and instance IDs after restart. Preserve a purchase key across transport retries and inspect history if its outcome is unknown. Never replay a write automatically at the gateway. If reverting, redeploy the previous compatible API and frontend together and return to one worker before disabling shared limits. Check existing image columns and migration history before rollback. The scaling code adds no database migration. Keep durable booking history and never roll back by clearing inventory.


## Booking confirmation emails

The API sends ticket-style HTML and plain-text alternatives through [Brevo's transactional email API](https://developers.brevo.com/reference/send-transac-email) over HTTPS. [Render Free restricts outbound SMTP](https://render.com/docs/free). This integration uses port 443 and runs inside the existing API process. [Brevo Free](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) includes 300 sends per day across the account. Keep the free plan, check remaining sends and Render bandwidth, and leave email disabled during load tests. No separate worker or paid add-on is required.

### Account email and password recovery

The existing `BOOKING_EMAIL_ENABLED` switch now covers all five email types. Successful registration sends a welcome, explicit sign-in sends an alert, and a committed purchase sends a receipt. A password reset request can send a code and a successful change sends a security notice. Restoring an existing session, failing a sign-in or retrying a committed purchase sends nothing. All messages use the same sender and quota. Event and sign-in times are labeled UTC.

Before rolling out, apply the [migration and column permissions](POSTGRESQL.md#account-recovery-upgrade) to the target database. Confirm all instances use the same JWT signing key within an environment, a distinct key between environments and the updated session check. Leave mail off during synthetic load tests. Set `BOOKING_EMAIL_FROM` to the exact address marked verified in Brevo. It can differ from the buyer's address. A provider rejection does not reverse a purchase, registration, login or password change.

### Enable for one test inbox

1. In a Brevo Free account, [add and verify a sender](https://help.brevo.com/hc/en-us/articles/208836149-Create-a-new-sender-From-name-and-From-email) under **Settings → Senders, Domains, IPs → Senders**. Use House List as the sender name. Check that the account can send transactional mail.
2. [Create a dedicated API key](https://help.brevo.com/hc/en-us/articles/40159485019794-Create-and-manage-your-API-keys) under **Settings → SMTP & API → API Keys & MCP**. Limit access to sending transactional email where available. Keep separate keys for staging and production.
3. Set the variables below in the ignored backend `.env` locally or under **Render → API web service → Environment**. Keep secrets out of Vercel, Vite, source control and logs. Replace the placeholders privately. Preserve existing database and authentication settings.

```dotenv
APP_ENV=staging
BOOKING_EMAIL_ENABLED=true
BREVO_API_KEY=<server-side API key>
BOOKING_EMAIL_FROM=<verified sender address>
BOOKING_EMAIL_TEST_RECIPIENT=<your test buyer's email address>
BOOKING_EMAIL_CURRENCY=INR
```

4. Restart the API or save and deploy on Render. Sign in with that exact buyer address, book one staging ticket and check My Bookings, Brevo's transactional logs and the inbox. The allowlist skips all other accounts, including OTP generation and password changes. The request screen always gives the same generic response. Use the matching account to test recovery. It never redirects another buyer's receipt to the test inbox. Match the two-decimal currency to the frontend's `VITE_CURRENCY`.
5. For general delivery on the production service, use the production key and sender, set `APP_ENV=production` and clear `BOOKING_EMAIL_TEST_RECIPIENT`. Keeping an address set restricts delivery even in production. Registration does not verify mailbox ownership, so keep the test restriction until the risk of unwanted mail and quota abuse is addressed. To disable delivery, set `BOOKING_EMAIL_ENABLED=false` and restart the API.

### Delivery semantics

For receipts, only a new purchase that commits triggers a send attempt. The server uses the signed-in account's stored address and the event snapshot from the purchase transaction. Brevo receives the address, event name, venue, UTC start time, ticket count, total and booking reference. Checkout never asks for device permission or an alternate recipient.

Delivery is best effort. When an OTP is delayed, allow a minute before requesting another code. Only the most recent code works. Check Brevo’s transactional log for delivery, errors or quota exhaustion. Keep the provider’s logs restricted because transactional emails can contain live reset codes. Never paste a real code into support tickets or logs. The database connection is released before the HTTPS request starts. The API does not wait for the provider, retry a timed-out send or resend on purchase replay. A process restart, timeout (three seconds), quota exhaustion or provider failure can leave a confirmed booking without an email. A provider acceptance is not proof of inbox delivery. Use My Bookings to check tickets and avoid placing another order because an email is missing.
