param([string]$Output = 'phase2-benchmark-docker.json', [switch]$Phase3)

$ErrorActionPreference = 'Stop'
$container = 'ticket-phase2-bench-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$metrics = [System.IO.Path]::GetFullPath($Output + '.resources.json')
$job = $null
try {
    docker run --rm -d --name $container -e POSTGRES_HOST_AUTH_METHOD=trust -p '127.0.0.1::5432' postgres:18.3 -c track_io_timing=on | Out-Null
    if ($LASTEXITCODE) { throw 'Could not start benchmark container' }
    $ready = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        docker exec $container pg_isready -h 127.0.0.1 -U postgres -d postgres 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'Benchmark container did not become ready' }
    $port = (docker port $container 5432/tcp).Split(':')[-1]
    $env:PG_BENCH_ADMIN_URL = 'postgresql://postgres@127.0.0.1:' + $port + '/postgres'
    $env:PG_BENCH_BACKEND = 'Docker postgres:18.3'
    $image = docker inspect --format '{{.Image}}' $container
    $job = Start-Job -ArgumentList $container -ScriptBlock {
        param($name)
        while ($true) {
            $row = docker stats --no-stream --format '{{json .}}' $name 2>$null
            if ($LASTEXITCODE -eq 0 -and $row) {
                [pscustomobject]@{ timestamp = [DateTime]::UtcNow.ToString('o'); docker = ($row | ConvertFrom-Json) }
            }
            Start-Sleep -Seconds 1
        }
    }
    $benchmarkArgs = @($Output)
    if ($Phase3) { $benchmarkArgs += '--phase3' }
    node --expose-gc benchmarks/phase2.mjs @benchmarkArgs
    if ($LASTEXITCODE) { throw 'Benchmark reported a failure or inventory discrepancy' }
} finally {
    if ($job) {
        Stop-Job $job
        $samples = @(Receive-Job $job | Select-Object timestamp,docker)
        Remove-Job $job
        $dockerServer = docker info --format '{{.ServerVersion}}'
        $dockerCpus = docker info --format '{{.NCPU}}'
        $dockerMemoryBytes = docker info --format '{{.MemTotal}}'
        @{ image = $image; dockerServer = $dockerServer; dockerCpus = $dockerCpus; dockerMemoryBytes = $dockerMemoryBytes; samples = $samples } |
            ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 -LiteralPath $metrics
    }
    docker stop $container 2>$null | Out-Null
}
