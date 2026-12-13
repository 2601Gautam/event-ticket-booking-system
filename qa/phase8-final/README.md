# Phase 8 verification

The unchanged backend, including all security, repository, transaction and concurrent PostgreSQL cases, passed the complete Node run. Four measurement-harness tests are included in that count. The only subsequent application change was client-side purchase key generation. Browser tests then ran against the same API with clean fixtures.

| Check | Result |
|---|---|
| [Node tests](backend.txt) | 108 passed, 0 failed, 2 managed Upstash tests skipped |
| [Vitest components](vitest.txt) | 10 passed in 3 files |
| [Production build and Playwright](browser.txt) | 14 passed, including the replay check and all six layout widths |
| Backend type checking and frontend production build | Both passed |
| [NGINX regression](../../benchmarks/scale8/edge-check.mjs) | Busy GET reached two peers before the change and one after it, preserving Retry-After |
| [Inventory and failure injection](../../docs/phases/8/PHASE8-BENCHMARK.md) | No inventory discrepancies, overselling or extra receipts in the measured trials |

**132 passing tests** across Node, Vitest and Playwright. Cloud execution was explicitly excluded. The local-only endpoint consistency check accepted matched pooled and direct pairs with distinct Neon staging and production targets. No remote login, quota check against an account, migration or deployment was performed.

The [first browser run](first-browser.txt) passed 13 and timed out on the 1440px image check. The cause was not established. The final full run retained the timeout and image assertion, and the 1440px journey passed in 16.6 seconds. Separately, the new transport replay assertion failed before the client started sending a UUID and then passed. Local file paths and unrelated build warnings were omitted from test logs.

## Reproduce

Install backend and frontend dependencies with `npm ci` and `npm --prefix frontend ci`. Set PG_TEST_ADMIN_URL to a dedicated loopback PostgreSQL admin database. The test harness creates and drops its own databases. Use Node 24 and installed Chrome.

```powershell
npm run typecheck
node --test --test-concurrency=4
Set-Location frontend
npm run build
.\node_modules\.bin\vitest.cmd run
$env:PLAYWRIGHT_CHANNEL='chrome'
$env:PLAYWRIGHT_API_PORT='3058'
$env:PLAYWRIGHT_WEB_PORT='5198'
$env:UI_AUDIT_DIR=Join-Path $env:TEMP 'phase8-ui'
node qa/e2e.mjs
```

[Docker gateway and benchmark reproduction](../../benchmarks/scale8/README.md) is separate from the standard browser regression.

The [99 axe scans](accessibility.json) recorded no automated violations across the checked screens and widths. Manual accessibility review remains necessary. Incomplete rule IDs are preserved in the JSON.
