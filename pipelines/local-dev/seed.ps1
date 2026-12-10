<#
.SYNOPSIS
  Runs the RoleCue demo seed script against local Postgres (127.0.0.1:$DB_PORT)
  and sets all 15 local demo accounts' password to $LocalPassword (default: "123").
#>
param(
  [string]$LocalPassword = "123"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$EnvFile = Join-Path $RepoRoot ".env"

if (-not (Test-Path $EnvFile)) { throw "Missing .env at $EnvFile." }

$map = @{}
foreach ($raw in Get-Content $EnvFile) {
  $line = $raw.Trim()
  if (-not $line -or $line.StartsWith("#")) { continue }
  $idx = $line.IndexOf("=")
  if ($idx -le 0) { continue }
  $map[$line.Substring(0, $idx).Trim()] = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
}

$dbPort = if ($map["DB_PORT"]) { $map["DB_PORT"] } else { "5432" }
$encodedUser = [System.Uri]::EscapeDataString($map["DB_USERNAME"])
$encodedPass = [System.Uri]::EscapeDataString($map["DB_PASSWORD"])
$dbName = $map["DB_DATABASE"]

$env:SEED_DATABASE_URL = "postgres://${encodedUser}:${encodedPass}@127.0.0.1:${dbPort}/${dbName}?sslmode=disable"
# seed-demo.mjs enforces 8-128 chars for staging/prod safety; set-demo-password.mjs applies the local dev password right after.
$env:ROLECUE_DEMO_PASSWORD = if ($LocalPassword.Length -ge 8) { $LocalPassword } else { "LocalSeedBootstrap123!" }

$bun = Join-Path $env:USERPROFILE ".bun\bin\bun.exe"
if (-not (Test-Path $bun)) { $bun = "bun" }

Write-Host "[seed] Running api/migrations/seed-demo.mjs seed against 127.0.0.1:$dbPort/$dbName..." -ForegroundColor Cyan
& $bun (Join-Path $RepoRoot "api\migrations\seed-demo.mjs") seed
if ($LASTEXITCODE -ne 0) {
  Write-Host "[seed] Seed skipped or already present; applying local demo password..." -ForegroundColor Yellow
}

& $bun (Join-Path $PSScriptRoot "set-demo-password.mjs") $LocalPassword
if ($LASTEXITCODE -ne 0) { throw "Failed to set local demo password." }
Write-Host "[seed] Ready! All 15 local demo accounts now use password: $LocalPassword" -ForegroundColor Green
