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

1. Use separate environments for each API, browser origin, JWT signing key, database role and Neon branch. Confirm that direct and pooled endpoint names match within each environment and differ between environments. Run the migration job with Node 24, `npm ci`, the matching `DIRECT_URL` and `npm run db:migrate`. Keep that role out of the API. See [database permissions](POSTGRESQL.md).
2. On Render set the project root to the repository root. Build with `npm ci`, start with `npm start`, and configure `/readyz` for readiness. Use the provider's PORT and RENDER settings. Set DATABASE_URL to the pooled runtime connection with TLS, PG_CONNECTION_MODE to transaction-pooler, CORS_ORIGINS to the exact HTTPS browser origin, and JWT_SIGNING_KEY to an independent base64url secret of at least 32 random bytes. Set the runtime role's lock, statement and idle-transaction limits separately. Pooler mode omits per-connection session settings. Keep the local container flag unset.
3. Stay on one worker with AUTH_LIMIT_MODE=memory and EVENT_CACHE_ENABLED=false. Leave TRUSTED_PROXY_IP unset unless one ingress address is verified and it overwrites forwarding headers. Shared NAT or proxies can collapse IP buckets. A process restart clears memory counters. The code rejects multi-worker memory mode when REPLICA_COUNT declares multiple workers. No production Redis mode is enabled.
4. On Vercel enable “Include source files outside of the Root Directory” for the shared password policy in `src/auth/new-password.ts`. Use root `frontend`, install `npm ci`, build `npm run build`, output `dist`. Set VITE_API_URL to the corresponding HTTPS API origin without the /api suffix and VITE_CURRENCY to the desired two-decimal currency. No credentials belong in Vite variables. Rebuild after changing the origin. HTTPS is required for secure cross-site cookies and the browser UUID generator outside loopback.
5. Test readiness, allowed origins, account creation, reload, authentication, role checks and one synthetic purchase and cancellation on staging only. Avoid load generation on hosted services. Verify provider quotas before any future cloud campaign. There is no hosted multi-instance validation in this release.

## Capacity changes and rollback

Size the pool for all simultaneous processes, including rolling replacements. Configure both REPLICA_COUNT and PG_TOTAL_BUDGET, then omit PG_POOL_MAX or keep it at or below the integer share. The lab uses 16 total. Do not copy that allowance to Neon without measuring actual headroom. See [staging guards](STAGING.md) and the [shared-counter isolation requirements](phases/8/PHASE8-SCALING.md#free-service-boundary).

Drain a retiring worker before removing it. Verify readiness and instance IDs after restart. Preserve a purchase key across transport retries and inspect history if its outcome is unknown. Never replay a write automatically at the gateway. If reverting, redeploy the previous compatible API and frontend together and return to one worker before disabling shared limits. Check existing image columns and migration history before rollback. The scaling code adds no database migration. Keep durable booking history and never roll back by clearing inventory.

[Optional EC2 staging](../infra/ec2/README.md) requires verified cost coverage and separate approval. The host deployment is disabled and unverified.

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
