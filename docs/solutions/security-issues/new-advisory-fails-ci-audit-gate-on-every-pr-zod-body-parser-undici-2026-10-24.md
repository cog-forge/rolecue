---
title: New npm advisory fails the CI audit gate on every PR (zod, body-parser, undici)
date: 2026-10-24
category: security-issues
module: CI dependency audit (frontend and auth)
problem_type: security_issue
component: tooling
symptoms:
  - "Auth job fails at `bun audit --audit-level=high` and Frontend fails in `make frontend-audit` on a branch that changes no dependency"
  - "The branch changes nothing under auth/ and main's last CI run, the day before, was green"
  - "`bun audit fix --dry-run` lists zod 3.25.76 as blocked by a dependent's range (shadcn@4.21.0 depends on zod@^3.24.1)"
root_cause: config_error
resolution_type: dependency_update
severity: high
tags: [dependency-audit, bun-audit, ghsa, zod, shadcn, lockfile, ci]
---

# New npm advisory fails the CI audit gate on every PR (zod, body-parser, undici)

## Problem

CI's dependency audit gate started failing on every pull request with no code change, because three GitHub advisories were published after main's last green run (2026-10-23): GHSA-mrhx-c7xc-m3w5 (zod `<4.6.6`), GHSA-27r3-jxmh-p828 (body-parser `>=2.0.0 <2.4.0`) and GHSA-xjj6-f33q-929c (undici `>=7.18.0 <7.30.1` and `>=8.0.0 <8.12.2`). Nothing merged until the lockfiles moved. The gate is `bun audit --audit-level=high`: the Auth job runs it directly (`.github/workflows/ci.yml`), the Frontend job through `make frontend-audit`.

The fix is on PR #55 (cog-forge/rolecue), not yet merged; CI on that PR is fully green.

## Symptoms

- Auth and Frontend fail at the audit step while install, format, lint, typecheck and unit tests pass.
- The branch touches neither `auth/` nor any dependency (`git diff --stat origin/main...HEAD -- auth` is empty), so the cause is time, not the diff.
- `zod` was pinned exactly to `4.5.4` in both `frontend/package.json` and `auth/package.json`, so a bump had to touch two packages.

## What Didn't Work

- `gh run view <run> --log-failed` refuses while any other job of the run is still going ("logs will be available when it is complete"). Read the finished job instead: `gh api --allow-escape-sequences repos/<owner>/<repo>/actions/jobs/<job_id>/logs`, then strip ANSI with `sed -E 's/\x1b\[[0-9;]*m//g'`.
- Reproducing with the Bun on the dev machine: Bun 1.3.0 stops with `Error loading lockfile: UnknownLockfileVersion`. CI pins `BUN_VERSION: 1.4.2`, which writes lockfile v2, so `bun audit` and `bun audit fix` cannot even read `bun.lock` locally.
- Bumping zod to 4.6.7 alone. It cleared Auth but not Frontend: `shadcn@4.21.0` keeps its own nested `shadcn/zod` at 3.25.76. The zod advisory range `<4.6.6` covers every 3.x release and zod 3.x never received a patch, so no zod 3 version is safe.

## Solution

1. Read which advisories fail and through which path. The audit output names them (`shadcn > @modelcontextprotocol/sdk > zod`, `jsdom > undici`, ...).
2. **One exact pin, one package** (zod 4.5.4 to 4.6.7 in `auth/` and `frontend/`): change the `package.json` pin plus three lines in each `bun.lock` (the workspace entry, the package version, the `sha512` integrity). Check the integrity against the real tarball (`npm pack zod@4.6.7`, base64 of its sha512). CI's `bun install --frozen-lockfile` accepted the hand edit and the Auth job went green.
3. **Anything wider: use the real Bun 1.4.2.** Download the official release asset (`bun-windows-x64.zip`, 38 MB, from the `oven-sh/bun` GitHub release `bun-v1.4.2`), compare its sha256 with the release's `SHASUMS256.txt`, unzip into a scratch folder and call that binary. The global Bun stays at 1.3.0.
4. Run `bun audit fix --dry-run` first. It splits the list into "fixing" (within every dependent's range) and "blocked by a dependent's range".
5. For the blocked entry, bump the dependent, not the vulnerable package: `bun add --exact --ignore-scripts shadcn@4.22.1` (4.22.1 requires `zod ^4.2.0`), then `bun audit fix --ignore-scripts`. Result: body-parser 2.4.0, undici 7.30.1 and 8.12.2, and no `shadcn/zod` entry left; the lock diff was 33 lines added, 27 removed, all explained by the shadcn bump and the audit fixes.
6. Check the bumped dependent's own surface. Here `shadcn` is a runtime dependency: `frontend/src/app/globals.css` has `@import "shadcn/tailwind.css"`, which is an npm package subpath (the package's `exports` map it to `dist/tailwind.css`), not a file in this repo. Between 4.21.0 and 4.22.1 that stylesheet only gains a `prefers-reduced-motion` rule for a `.shimmer` utility, and nothing under `frontend/src` uses `shimmer`, so there is no styling change.
7. Re-run the exact CI command, including the Makefile's temporary exception: `bun audit --audit-level=high --ignore GHSA-vfj7-8cjw-p6xm`. It must exit 0.

## Why This Works

Audit results depend on the advisory database at run time, so a lockfile that was clean yesterday can fail today without a commit. `bun audit fix` raises a package to the lowest version that satisfies every dependent's range. When no such version exists (zod 3.x) the only lever is the dependent that holds the old range, which is why shadcn had to move.

## Prevention

- When the audit gate fails on a branch that changes no dependency, compare main's last run and diff the failing package before touching code.
- Do not add `--ignore` entries on your own. The existing `frontend-audit` exception in `Makefile` is labelled "User-approved, tooling-only" and expires after 2026-11-17 UTC; a new one is a decision for the user.
- Exact pins are copied between packages: `auth/` was created in PR #47 with the same `zod 4.5.4` pin the frontend had since PR #2. Bump every copy in the same change.
- Verify a hand-edited lockfile through CI's frozen install, not through a local Bun older than 1.4.

## Related Issues

- PR #55 (cog-forge/rolecue): the fix, and the CI runs that show it.
- PR #2 (frontend skeleton) and PR #47 (auth extraction): where the pins came from.
