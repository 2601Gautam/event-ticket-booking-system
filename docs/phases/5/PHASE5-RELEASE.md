# Phase 5 release review

The Express/PostgreSQL backend and React/TypeScript/Tailwind SPA cover the assessment’s required authentication, event, search, administration, booking and cancellation endpoints and screens. Event codes are unique, bookings retain their purchase price, and cancellation checks owner and event time. The last-seat and double-cancellation browser races verify one successful write and one conflict each. PostgreSQL remains authoritative across API processes.

## Verification

83 backend tests, 10 component tests, 3 formatting tests and 10 production browser tests passed. Backend and frontend TypeScript checks passed. Backend coverage was 99.60% lines and 93.62% branches. Component-only coverage was 57.45% lines and 73.33% branches. Browser journeys cover the administrator and routing modules separately.

The audit captured 16 states at 390, 768 and 1440 CSS pixels. The warm paper surfaces, charcoal text, restrained vermilion actions, serif headings and concert photograph carry through discovery and booking. The administration screen uses a compact table or mobile list. Automated axe scans found zero violations across the 48 captures. Escape restores dialog focus. Emulation on Chromium leaves physical touch, assistive technology and other engines unverified.

## Production lab measurements

Three measured journeys per device and build followed a warm-up. Each used a fresh browser context and a real API with 24 synthetic events on disposable loopback PostgreSQL. Search selects one event; each purchase is cancelled after timing. Lighthouse simulated a cold login navigation using its desktop and mobile presets. Journey throttling used 20 ms/10 Mbps/1× CPU on desktop and 150 ms/1.6 Mbps/4× CPU on mobile. React measurements use a separate production profiling renderer. These are lab results. Local background activity and three samples limit attribution.

| Device | Metric | Control median (range) | Release median (range) | Change |
|---|---|---:|---:|---:|
| desktop | Lighthouse performance | 100.0 (100.0–100.0) | 100.0 (100.0–100.0) | +0.0% |
| desktop | Lighthouse accessibility | 100.0 (100.0–100.0) | 100.0 (100.0–100.0) | +0.0% |
| desktop | FCP ms | 209.8 (209.7–210.8) | 208.9 (206.5–214.6) | -0.4% |
| desktop | LCP ms | 548.2 (467.7–550.6) | 208.9 (206.5–214.6) | -61.9% |
| desktop | CLS | 0.00001 (0.00001–0.00001) | 0.00013 (0.00013–0.00013) | +1045.1% |
| desktop | TBT ms | 0.0 (0.0–0.0) | 0.0 (0.0–0.0) | — |
| desktop | Initial requests | 9.0 (9.0–9.0) | 7.0 (7.0–7.0) | -22.2% |
| desktop | Initial transfer bytes | 172779.0 (172779.0–172779.0) | 171495.0 (171495.0–171495.0) | -0.7% |
| desktop | Sign-in to listing ms | 305.9 (298.7–315.9) | 294.4 (252.0–303.1) | -3.8% |
| desktop | Search ms | 64.9 (53.8–71.7) | 75.8 (71.6–77.6) | +16.8% |
| desktop | Booking ms | 64.4 (64.2–111.0) | 57.4 (57.4–79.9) | -10.9% |
| desktop | JS heap MiB | 5.4 (5.4–5.4) | 5.5 (5.5–5.5) | +2.8% |
| desktop | Catalog response to frame ms | 56.5 (52.2–65.3) | 46.5 (40.2–49.5) | -17.7% |
| desktop | Longest sampled interaction ms | 24.0 (24.0–24.0) | 24.0 (24.0–32.0) | +0.0% |
| desktop | Peak catalog React commit ms (control) | — | 35.3 | — |
| desktop | Peak catalog React commit ms (release) | — | 30.5 | — |
| mobile | Lighthouse performance | 98.0 (97.0–98.0) | 100.0 (100.0–100.0) | +2.0% |
| mobile | Lighthouse accessibility | 100.0 (100.0–100.0) | 100.0 (100.0–100.0) | +0.0% |
| mobile | FCP ms | 760.4 (758.6–760.5) | 756.9 (756.3–757.4) | -0.4% |
| mobile | LCP ms | 2336.7 (2303.0–2351.5) | 756.9 (756.3–757.4) | -67.6% |
| mobile | CLS | 0.00001 (0.00001–0.00001) | 0.00024 (0.00024–0.00024) | +3622.1% |
| mobile | TBT ms | 91.8 (61.7–145.8) | 5.0 (4.0–7.0) | -94.6% |
| mobile | Initial requests | 9.0 (9.0–9.0) | 7.0 (7.0–7.0) | -22.2% |
| mobile | Initial transfer bytes | 172779.0 (172779.0–172779.0) | 171495.0 (171495.0–171495.0) | -0.7% |
| mobile | Sign-in to listing ms | 1581.7 (1451.9–2000.2) | 1131.2 (1124.5–1141.9) | -28.5% |
| mobile | Search ms | 463.9 (418.5–691.7) | 277.5 (252.5–304.5) | -40.2% |
| mobile | Booking ms | 264.9 (246.0–277.6) | 212.8 (210.4–213.2) | -19.7% |
| mobile | JS heap MiB | 5.5 (5.5–5.5) | 5.6 (5.6–5.6) | +1.6% |
| mobile | Catalog response to frame ms | 461.1 (427.4–822.9) | 227.7 (188.8–230.0) | -50.6% |
| mobile | Longest sampled interaction ms | 168.0 (144.0–328.0) | 80.0 (64.0–80.0) | -52.4% |
| mobile | Peak catalog React commit ms (control) | — | 293.1 | — |
| mobile | Peak catalog React commit ms (release) | — | 127.2 | — |

Control total emitted JavaScript: 329126 bytes, 107324 bytes individually gzip-compressed.

Release total emitted JavaScript: 328879 bytes, 106773 bytes individually gzip-compressed.

The sign-in form now ships with the shell, removing two serial JavaScript requests. Protected features remain lazy. Discovery already requests 12 events per page, cancels superseded reads and submits filters explicitly. The lead image uses responsive WebP and appears above the fold. Prefer measuring hosted transfer, API RTT and rendering on physical devices before adding memoization, caching or further font changes.

## Reproduction and deployment

Install dependencies in both package roots. Set PG_TEST_ADMIN_URL to the disposable loopback PostgreSQL administrator URL and PLAYWRIGHT_CHANNEL to an installed Chromium channel. From frontend run `npm test`, `npm exec -- vitest run --coverage`, `node qa/e2e.mjs` and `node qa/benchmark.mjs repeat`. The benchmark requires a fresh output label. The initial before run and matched control are preserved. The baseline directory contains only a build inventory from an aborted preflight.

[Browser test log](../../../qa/phase5/browser.txt) · [Component coverage](../../../qa/phase5/component-coverage.json) · [Backend test log](../../../qa/phase5/release-backend.txt) · [Screenshots and axe reports](../../../qa/phase5/screens) · [Raw release measurements and compressed Lighthouse reports](../../../qa/phase5/release) · [Deployment guide](PHASE5-IMPLEMENTATION.md#deployment-preparation)

GitHub listed zero deployments. No verified staging Vercel/Render pair was configured. The earlier pooled and direct Neon staging read-only checks succeeded. Full-stack cloud timings remain unavailable. Tokens expire in memory, booking POSTs have no server idempotency key, and uncertain write outcomes require checking history.
