---
name: rolecue-local-dev
description: >-
  Initializes, restarts, stops, or seeds the RoleCue application locally using
  the fast native dev pipeline (Docker for prebuilt Postgres + Caddy only;
  native Auth, Go API with Air hot-reload, and Next.js HMR). Activate when the
  user asks to "init the app", "start the app", "run local dev", "stop the app",
  or "seed demo data".
---

# RoleCue Fast Native Local Dev Runbook

Never rebuild the slow full-Docker app images (`rolecue-api-dev`, `rolecue-auth-dev`, `rolecue-frontend-dev`) for routine local development. Use the grouped pipeline under `pipelines/local-dev/`.

## 1. Initialize / Start the App
Run from the repository root as a daemon process (`IsDaemon: true`):
```powershell
.\pipelines\local-dev\start.ps1
```
For faster repeat starts when dependencies and migrations are already synced:
```powershell
.\pipelines\local-dev\start.ps1 -SkipInstall -SkipMigrate
```

### What `start.ps1` Does
1. Ensures Bun `>= 1.4.0` and `air` are installed.
2. Syncs `auth/` and `frontend/` dependencies (unless `-SkipInstall`).
3. Stops conflicting Docker app containers (`rolecue-api`, `rolecue-auth`, `rolecue-frontend`).
4. Starts prebuilt `postgres` + `caddy` via `pipelines/local-dev/compose.infra.yaml` (reusing `rolecue_postgres-data`).
5. Runs native SQL migrations via `api/.tools/migrate-v4.19.0/migrate.exe up` (unless `-SkipMigrate`).
6. Launches `pipelines/local-dev/dev-runner.mjs` with prefixed colored logs (`[auth]`, `[api]`, `[web]`) in one terminal; `Ctrl+C` stops all 3 native services cleanly.

### Verify Health
- Web (via Caddy): `http://localhost:3000`
- Go API: `http://localhost:8080`
- Auth (via Caddy same-origin): `http://localhost:3000/api/auth/*`

## 2. Stop the App
```powershell
.\pipelines\local-dev\stop.ps1
# Also stop Postgres + Caddy containers:
.\pipelines\local-dev\stop.ps1 -StopInfra
```

## 3. Seed Demo Data
```powershell
.\pipelines\local-dev\seed.ps1
```
All 15 demo accounts and fixtures are documented in `DEMO_SEED_CREDENTIALS.md`.

## 4. Windows Environment Notes
- Always set `$env:GOARCH = 'amd64'` before running any native `go` command (`go vet`, `go build`, `go test`, `air`) on this machine — default `386` fails compiling `bytedance/sonic`.
- Never run `migrate-down*` and never edit `.env*` or `CLAUDE.md`.
