# RoleCue Pipelines

| Pipeline | Folder | Purpose | Entrypoint |
|---|---|---|---|
| **Local Dev (Fast Native)** | [local-dev/](local-dev/README.md) | Prebuilt Docker Postgres + Caddy; native Auth, Go API (`air`), and Next.js HMR in one terminal | `.\pipelines\local-dev\start.ps1` |
| **UI Refactor (design → style → motion → review)** | [ui-refactor/](ui-refactor/README.md) | 9-phase pipeline to audit and refactor the whole UI from the user perspective, orchestrating ui-ux-pro-max, ui-styling, Penpot, Hallmark, frontend-design, web-design-guidelines, brand-guidelines, theme-factory, find-animation-opportunities | `node pipelines/ui-refactor/scripts/inventory.mjs --run <id>` |
| **Bug Fixing (claim → fix → proof → DONE)** | [bug-fixing/](bug-fixing/README.md) | Takes reported bugs one at a time: hearts the message to claim it, fixes it, posts a BEFORE and AFTER picture for UI bugs and replies `DONE` | `node pipelines/bug-fixing/scripts/claim.mjs <message link>` |
| **Bug Report (push an open bug + evidence)** | [bug-report/](bug-report/README.md) | Posts one unfixed bug with a description and screenshots to the team's Discord bug channel for a member to fix | `node pipelines/bug-report/scripts/report-bug.mjs <bug.json>` |
