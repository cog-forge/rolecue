# RoleCue Fast Native Dev Pipeline (`pipelines/local-dev/`)

Zero slow Docker image builds: Docker runs **only** the two prebuilt infrastructure containers (`pgvector/pgvector:pg18`, PostgreSQL 18 with pgvector, + `caddy:2.10.2-alpine`), while all three application codebases run natively on Windows with instant hot-reload in a **single unified terminal**.

---

## Architecture

| Component | Mode | Port / URL | Hot-Reload |
|---|---|---|---|
| **PostgreSQL 18.6** | Docker (prebuilt, reuses `rolecue_postgres-data`) | `127.0.0.1:${DB_PORT}` | — |
| **Caddy 2.10** | Docker (prebuilt, `pipelines/local-dev/Caddyfile.native`) | `http://localhost:3000` | — |
| **`[auth]` Better Auth** | Native (`bun --watch`) | `0.0.0.0:3001` (via Caddy `/api/auth/*`) | Instant on `.ts` save |
| **`[api]` Go API** | Native (`air` + `GOARCH=amd64`) | `http://localhost:8080` | ~1s rebuild on `.go` save |
| **`[web]` Next.js** | Native (`bun run dev:container`) | `0.0.0.0:3002` (via Caddy `:3000`) | Instant Turbopack HMR |

---

## Commands

### Start everything (recommended)
```powershell
.\pipelines\local-dev\start.ps1
```
- Upgrades local Bun if `< 1.4.0` and installs `air` if missing (first run only).
- Syncs `auth/` and `frontend/` dependencies (skip on repeat runs with `-SkipInstall`).
- Stops heavy Docker app containers (`rolecue-api`, `rolecue-auth`, `rolecue-frontend`) if they were running.
- Starts `postgres` + `caddy` via `pipelines/local-dev/compose.infra.yaml`.
- Runs SQL migrations natively via `api/.tools/migrate-v4.19.0/migrate.exe`.
- Streams prefixed colored logs (`[auth]`, `[api]`, `[web]`) in one terminal. **Press `Ctrl+C` once to stop all 3 native services cleanly.**

### Fast restart (skip `bun install` + migrations)
```powershell
.\pipelines\local-dev\start.ps1 -SkipInstall -SkipMigrate
```

### Stop stray processes (or also stop Postgres + Caddy)
```powershell
.\pipelines\local-dev\stop.ps1
.\pipelines\local-dev\stop.ps1 -StopInfra
```

### Seed demo data
```powershell
.\pipelines\local-dev\seed.ps1
# Or with a custom password (8–128 chars):
.\pipelines\local-dev\seed.ps1 -DemoPassword "MyDemoPassword123!"
```
See [api/migrations/README-demo.md](../../api/migrations/README-demo.md) for all 15 seeded accounts and demo flows.
