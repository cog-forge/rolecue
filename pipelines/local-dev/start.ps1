<#
.SYNOPSIS
  Fast native local-dev launcher for RoleCue.
  - Docker runs ONLY prebuilt infra: Postgres + Caddy (zero Docker image builds).
  - Auth (:3001), Go API via Air (:8080), and Next.js Frontend (:3002) run natively with instant hot-reload.
  - Streams prefixed colored logs ([auth], [api], [web]) in one terminal; Ctrl+C stops all.
#>
param(
  [switch]$SkipInstall,
  [switch]$SkipMigrate
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$ComposeFile = Join-Path $PSScriptRoot "compose.infra.yaml"
$EnvFile = Join-Path $RepoRoot ".env"

if (-not (Test-Path $EnvFile)) {
  throw "Missing .env at $EnvFile. Create it before running pipelines/start.ps1."
}

function Get-DotEnvMap([string]$Path) {
  $map = @{}
  foreach ($raw in Get-Content $Path) {
    $line = $raw.Trim()
    if (-not $line -or $line.StartsWith("#")) { continue }
    $idx = $line.IndexOf("=")
    if ($idx -le 0) { continue }
    $k = $line.Substring(0, $idx).Trim()
    $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
    $map[$k] = $v
  }
  return $map
}

$envMap = Get-DotEnvMap $EnvFile
$dbPort = if ($envMap.ContainsKey("DB_PORT") -and $envMap["DB_PORT"]) { $envMap["DB_PORT"] } else { "5432" }
$dbUser = $envMap["DB_USERNAME"]
$dbPass = $envMap["DB_PASSWORD"]
$dbName = $envMap["DB_DATABASE"]

# 1. Ensure Bun >= 1.4.0 (lockfile v2)
$bun = Join-Path $env:USERPROFILE ".bun\bin\bun.exe"
if (-not (Test-Path $bun)) {
  $bunCmd = Get-Command bun -ErrorAction SilentlyContinue
  if (-not $bunCmd) { throw "Bun not found. Install from https://bun.sh and re-run." }
  $bun = $bunCmd.Source
}
$bunVerStr = (& $bun --version).Trim()
$bunParts = $bunVerStr.Split(".")
if ([int]$bunParts[0] -lt 1 -or ([int]$bunParts[0] -eq 1 -and [int]$bunParts[1] -lt 4)) {
  Write-Host "[setup] Upgrading Bun ($bunVerStr -> latest) for bun.lock v2 compatibility..." -ForegroundColor Cyan
  & $bun upgrade
  if ($LASTEXITCODE -ne 0) { throw "bun upgrade failed." }
}

# 2. Ensure Air (Go live-reload) is installed
$airCandidates = @(
  (Join-Path $env:USERPROFILE "go\bin\air.exe"),
  (Join-Path $env:USERPROFILE "go\bin\windows_amd64\air.exe")
)
$air = $airCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $air) {
  $airCmd = Get-Command air -ErrorAction SilentlyContinue
  if ($airCmd) {
    $air = $airCmd.Source
  } else {
    Write-Host "[setup] Installing Air (github.com/air-verse/air) for Go hot-reload..." -ForegroundColor Cyan
    $env:GOARCH = "amd64"
    go install github.com/air-verse/air@latest
    if ($LASTEXITCODE -ne 0) { throw "Failed to install air." }
  }
}

# 3. Install JS dependencies if requested/needed
if (-not $SkipInstall) {
  Write-Host "[setup] Syncing auth dependencies..." -ForegroundColor Cyan
  Push-Location (Join-Path $RepoRoot "auth")
  & $bun install --frozen-lockfile --ignore-scripts
  Pop-Location
  if ($LASTEXITCODE -ne 0) { throw "bun install failed in auth/." }

  Write-Host "[setup] Syncing frontend dependencies..." -ForegroundColor Cyan
  Push-Location (Join-Path $RepoRoot "frontend")
  & $bun install --frozen-lockfile --ignore-scripts
  Pop-Location
  if ($LASTEXITCODE -ne 0) { throw "bun install failed in frontend/." }
}

# 4. Stop heavy full-Docker app containers if running so host ports 3001/3002/8080 are free
$oldContainers = @("rolecue-api", "rolecue-auth", "rolecue-frontend")
foreach ($name in $oldContainers) {
  $running = docker ps -q -f "name=^/${name}$" 2>$null
  if ($running) {
    Write-Host "[infra] Stopping Docker container $name (switching to fast native mode)..." -ForegroundColor Yellow
    docker stop $name | Out-Null
  }
}

# 5. Start prebuilt Postgres + Caddy infra containers (zero builds)
Write-Host "[infra] Starting Postgres + Caddy containers..." -ForegroundColor Green
# Windows PowerShell 5.1 turns docker's stderr progress lines into terminating errors under "Stop",
# so relax the preference for these native calls and rely on $LASTEXITCODE instead.
$prevEAP = $ErrorActionPreference
$ErrorActionPreference = "Continue"
docker compose --env-file $EnvFile -f $ComposeFile up -d --force-recreate caddy 2>&1 | ForEach-Object { "$_" }
docker compose --env-file $EnvFile -f $ComposeFile up -d postgres 2>&1 | ForEach-Object { "$_" }
$infraExit = $LASTEXITCODE
$ErrorActionPreference = $prevEAP
if ($infraExit -ne 0) { throw "Failed to start infra containers." }

# Wait for Postgres healthcheck
Write-Host "[infra] Waiting for Postgres on 127.0.0.1:$dbPort..." -ForegroundColor Green
for ($i = 0; $i -lt 30; $i++) {
  $health = docker inspect --format "{{.State.Health.Status}}" rolecue-postgres 2>$null
  if ($health -eq "healthy") { break }
  Start-Sleep -Seconds 1
}

# 6. Apply SQL migrations natively (<0.5s)
if (-not $SkipMigrate) {
  $migrateDir = Join-Path $RepoRoot "api\.tools\migrate-v4.19.0"
  $migrateBin = Join-Path $migrateDir "migrate.exe"
  if (-not (Test-Path $migrateBin)) {
    Write-Host "[setup] Installing golang-migrate v4.19.0 into $migrateDir..." -ForegroundColor Cyan
    New-Item -ItemType Directory -Force -Path $migrateDir | Out-Null
    $prevGoArch = $env:GOARCH
    $prevGoBin = $env:GOBIN
    $env:GOARCH = "amd64"
    $env:GOBIN = $migrateDir
    try {
      go install -tags "postgres" github.com/golang-migrate/migrate/v4/cmd/migrate@v4.19.0
      if ($LASTEXITCODE -ne 0 -or -not (Test-Path $migrateBin)) {
        throw "Failed to install migrate.exe (exit code $LASTEXITCODE)."
      }
    } finally {
      $env:GOARCH = $prevGoArch
      $env:GOBIN = $prevGoBin
    }
  }
  $encodedUser = [System.Uri]::EscapeDataString($dbUser)
  $encodedPass = [System.Uri]::EscapeDataString($dbPass)
  $dbUrl = "postgres://${encodedUser}:${encodedPass}@127.0.0.1:${dbPort}/${dbName}?sslmode=disable"
  Write-Host "[db] Running migrations up..." -ForegroundColor Green
  Push-Location (Join-Path $RepoRoot "api")
  # migrate.exe writes progress to stderr; relax "Stop" so PowerShell 5.1 does not abort on it.
  $prevEAP = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  & $migrateBin -path migrations -database $dbUrl up 2>&1 | ForEach-Object { "$_" }
  $migrateExit = $LASTEXITCODE
  $ErrorActionPreference = $prevEAP
  Pop-Location
  # golang-migrate v4 exits 0 on success or "no change", and non-zero (1) on actual SQL/dirty/auth errors.
  if ($migrateExit -ne 0) {
    throw "Migration failed with exit code $migrateExit"
  }
}

# 7. Launch unified native dev runner ([auth], [api], [web])
# Child processes write to stderr; relax "Stop" so the runner's logs are not treated as errors.
$ErrorActionPreference = "Continue"
node (Join-Path $PSScriptRoot "dev-runner.mjs") 2>&1 | ForEach-Object { "$_" }
