# Reproducing the Phase 8 lab

Use PowerShell 7, Node 24, Git, Docker Compose with Linux containers and cgroups v2. The report generator uses Python 3.10 and matplotlib 3.10.8. The driver, probe and controller are test tools. Never include the overlay or its private metrics port in a deployment. Only the Nginx gateway publishes a host port, on loopback. The driver has fixture privileges over the disposable database and uses its own synthetic signing key from the local lab. The driver connects only to Compose service names. No application .env or hosted data is required.

Run from the repository root in a fresh checkout with available port 18088 and subnet 172.29.84.0/24. Use a separate local results folder for each campaign. The following commands preserve the committed raw reports by relocating them in the **fresh checkout only**, then regenerate the tables beside the new raw files. Alternatively, leave the committed files untouched and call the runner with a unique prefix. The report generator expects the canonical names below.

```powershell
# For new runs use a disposable copy created from committed sources.
$lab = Join-Path $env:TEMP ("ticket-scale-" + [guid]::NewGuid())
git clone --local --no-hardlinks . $lab
Set-Location $lab
Rename-Item -LiteralPath benchmarks/scale8/raw -NewName previous
New-Item -ItemType Directory -Path benchmarks/scale8/raw
node infra/scale/setup.mjs
node --test benchmarks/scale8/metrics.test.mjs
$env:LAB_CPU='2'
$env:LAB_MEM='3072'
$env:SCALE_REPLICAS='1'
$stack = @('compose','--env-file','infra/scale/.env.local','-f','infra/scale/compose.yaml','-f','benchmarks/scale8/lab.yaml')
docker @stack up -d --build --wait
./benchmarks/scale8/run.ps1
node benchmarks/scale8/recovery.mjs benchmarks/scale8/raw/recovery.jsonl
$env:LAB_CPU='0.5'
$env:LAB_MEM='768'
$env:SCALE_REPLICAS='4'
docker @stack exec -T --index 1 api node lab/overhead.mjs > benchmarks/scale8/raw/overhead.jsonl
./benchmarks/scale8/run.ps1 -Series fixed -Only 2 -Prefix repeat
# Run only for sizes that passed 10 sustained clients and the 50/100 short screen.
./benchmarks/scale8/run.ps1 -Series validation
docker @stack down
python benchmarks/scale8/report.py
```

Stop on any script failure. If only one size qualifies use `-Only 4` or `-Only 8` for validation. Each controlled failure uses its own injected condition. The controller targets only the Compose project's worker IDs and local bridge. It resets only its exact rate keys, and the entire stack is disposable. Use teardown even after errors. Never substitute a non-lab database. A full run can take many minutes, including the natural one-minute global window. Avoid other traffic or simultaneous test runners. The migration SQL is applied to fresh temporary storage in order.

[Benchmark methodology and limitations](../../docs/phases/8/PHASE8-BENCHMARK.md)

### Gateway regression

The isolated test uses two fixture servers and no published ports. Run from the root.

```powershell
$edge = @('compose','-f','benchmarks/scale8/edge-check.yaml')
docker @edge up -d --wait
docker @edge exec -T --index 1 api node /check.mjs
docker @edge down
```

The pre-fix check at `c7ec7b8` observed two upstream requests for one 503. The revised template at `b0437bc` delivered one, retained Retry-After and routed a subsequent healthy request. The historical series used the old template. To compare both in a disposable clone, save the current template outside the repository, export the original template with `git show c7ec7b8:infra/scale/default.conf.template` into the disposable clone's template path before the initial series and restore the saved template after teardown. Repeat the four-worker validation with `./benchmarks/scale8/run.ps1 -Series validation -Only 4 -Prefix after`. Run teardown again before generating the report. Record any local template substitution separately from the HEAD revision logged by the runner.

The raw files include host UTC timestamps and source revisions. The active PowerShell runner was launched at `ea3bf37`. Its first campaign loaded a new driver process for each configuration. Later runs include the stricter discovery check added at `f930589`. The old two-worker imbalance remains in the archive. Newly launched runners also recreate the gateway before discovery. No timed request schedule changed during those harness corrections.
