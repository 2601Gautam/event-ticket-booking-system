param([string]$Series='fixed,growing,policy,special',[string]$Prefix='run',[int]$Only=0)
$ErrorActionPreference='Stop'
$compose=@('compose','--env-file','infra/scale/.env.local','-f','infra/scale/compose.yaml','-f','benchmarks/scale8/lab.yaml')
foreach ($group in $Series.Split(',')) {
  $sizes=switch ($group) {
    'fixed' {1,2,4,8}
    'growing' {1,2,4,8}
    'validation' {4,8}
    'policy' {2,4,8}
    'special' {4}
    default {throw 'Unknown series'}
  }
  foreach ($size in $sizes) {
    if($Only -and $Only -ne $size){continue}
    $env:SCALE_REPLICAS="$size"
    $env:LAB_CPU=if($group -in 'growing','validation'){'1'}else{[string](2/$size)}
    $env:LAB_MEM=if($group -in 'growing','validation'){'384'}else{[string](3072/$size)}
    $env:BALANCER_DIRECTIVE=if($group -eq 'policy'){'least_conn;'}else{''}
    $out="benchmarks/scale8/raw/$Prefix-$group-$size.jsonl"
    if(Test-Path $out){throw "Results already exist $out"}
    Write-Output "Starting $out"
    docker @compose up -d --wait --wait-timeout 90 2>&1 | Out-Null
    if($LASTEXITCODE){throw 'Local compose startup failed'}
    docker @compose up -d --force-recreate --no-deps --wait gateway 2>&1 | Out-Null
    if($LASTEXITCODE){throw 'Gateway restart failed'}
    $rev=git rev-parse HEAD
    @{kind='config';commit=$rev;group=$group;size=$size;cpu=$env:LAB_CPU;memoryMiB=$env:LAB_MEM;start=[datetime]::UtcNow.ToString('o')} | ConvertTo-Json -Compress | Set-Content -Encoding utf8NoBOM $out
    docker @compose exec -T driver node lab/driver.mjs $size $group | ForEach-Object {
      Add-Content -Encoding utf8NoBOM -LiteralPath $out -Value $_
      $record=ConvertFrom-Json $_
      if($record.stop.Count){Write-Output "$($record.workload) stopped at $($record.vu) due to $($record.stop)"}
    }
    if($LASTEXITCODE){throw "Stopped at $out"}
  }
}
