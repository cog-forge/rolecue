# RoleCue Pipelines

| Pipeline | Folder | Purpose | Entrypoint |
|---|---|---|---|
| **Local Dev (Fast Native)** | [local-dev/](local-dev/README.md) | Prebuilt Docker Postgres + Caddy; native Auth, Go API (`air`), and Next.js HMR in one terminal | `.\pipelines\local-dev\start.ps1` |
| **UI Refactor (design → style → motion → review)** | [ui-refactor/](ui-refactor/README.md) | 9-phase pipeline to audit and refactor the whole UI from the user perspective, orchestrating ui-ux-pro-max, ui-styling, Penpot, Hallmark, frontend-design, web-design-guidelines, brand-guidelines, theme-factory, find-animation-opportunities | `node pipelines/ui-refactor/scripts/inventory.mjs --run <id>` |
| **UI Fixing (report → fix → before/after proof)** | [ui-fixing/](ui-fixing/README.md) | Fixes reported UI bugs one at a time and posts each to Discord as one message with a description, a BEFORE picture and an AFTER picture | `node pipelines/ui-fixing/scripts/post-bug.mjs <bug.json>` |
