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

## Booking notifications

Checkout offers an optional browser notification for each purchase on supported HTTPS or localhost pages. Permission is requested only when the buyer selects the checkbox. The page must remain open until booking confirmation. Denying permission or disabling system notifications does not affect the transaction or the on-page receipt. Some mobile browsers require a service worker and cannot display this alert. There is no background push, email provider, API key, worker or additional Render service. Browser delivery adds no infrastructure cost.
