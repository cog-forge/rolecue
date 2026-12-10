<#
.SYNOPSIS
  Stops any native RoleCue dev listeners on ports 3001 (auth), 3002 (frontend), and 8080 (api).
  Pass -StopInfra to also stop the Postgres and Caddy Docker containers.
#>
param(
  [switch]$StopInfra
)

$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$ComposeFile = Join-Path $PSScriptRoot "compose.infra.yaml"
$EnvFile = Join-Path $RepoRoot ".env"

foreach ($port in @(3001, 3002, 8080)) {
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  foreach ($c in $conns) {
    if ($c.OwningProcess -gt 0) {
      Write-Host "[stop] Stopping process $($c.OwningProcess) on port $port..." -ForegroundColor Yellow
      taskkill /PID $c.OwningProcess /T /F 2>$null | Out-Null
    }
  }
}

if ($StopInfra) {
  Write-Host "[stop] Stopping Postgres + Caddy infra containers..." -ForegroundColor Yellow
  docker compose --env-file $EnvFile -f $ComposeFile stop postgres caddy
}

Write-Host "[stop] Done." -ForegroundColor Green
