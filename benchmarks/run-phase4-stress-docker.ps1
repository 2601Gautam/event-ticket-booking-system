param(
  [int]$Port = 55440,
  [string]$Output = 'phase4-stress-local.json'
)
$ErrorActionPreference = 'Stop'
$previousPassword = $env:POSTGRES_PASSWORD
$previousTarget = $env:PG_BENCH_ADMIN_URL
$previousContainer = $env:PG_STRESS_DOCKER_ID
$previousMode = $env:NODE_ENV
$container = $null
Push-Location (Join-Path $PSScriptRoot '..')
try {
  if ($env:NODE_ENV -eq 'production') { throw 'Database workloads are disabled in production' }
  $env:POSTGRES_PASSWORD = [Guid]::NewGuid().ToString('N')
  $name = 'ticket-phase4-stress-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
  $container = docker run --detach --name $name --cpus 6 --memory 4g --tmpfs /var/lib/postgresql `
    -p "127.0.0.1:${Port}:5432" -e POSTGRES_PASSWORD -e POSTGRES_USER=ticket_stress `
    postgres:18.3 -c track_io_timing=on
  if ($LASTEXITCODE) { throw 'Could not start the isolated workload container' }
  $env:PG_STRESS_DOCKER_ID = $container
  $env:PG_BENCH_ADMIN_URL = 'postgresql://ticket_stress:' + $env:POSTGRES_PASSWORD + "@127.0.0.1:$Port/postgres"
  for ($attempt = 0; $attempt -lt 40; $attempt++) {
    docker exec $container pg_isready -h 127.0.0.1 -U ticket_stress -d postgres | Out-Null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Milliseconds 500
  }
  if ($LASTEXITCODE) { throw 'The isolated workload database did not become ready' }
  node benchmarks/phase4-stress.mjs $Output local
  if ($LASTEXITCODE) { throw 'Local benchmark did not complete' }
} finally {
  if ($container -match '^[a-f0-9]{64}$') {
    docker stop $container | Out-Null
    docker rm $container | Out-Null
  }
  $env:POSTGRES_PASSWORD = $previousPassword
  $env:PG_BENCH_ADMIN_URL = $previousTarget
  $env:PG_STRESS_DOCKER_ID = $previousContainer
  $env:NODE_ENV = $previousMode
  Pop-Location
}
