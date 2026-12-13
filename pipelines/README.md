# RoleCue Pipelines

| Pipeline | Folder | Purpose | Entrypoint |
|---|---|---|---|
| **Local Dev (Fast Native)** | [local-dev/](local-dev/README.md) | Prebuilt Docker Postgres + Caddy; native Auth, Go API (`air`), and Next.js HMR in one terminal | `.\pipelines\local-dev\start.ps1` |
| **UI Refactor (design → style → motion → review)** | [ui-refactor/](ui-refactor/README.md) | 9-phase pipeline to audit and refactor the whole UI from the user perspective, orchestrating ui-ux-pro-max, ui-styling, Penpot, Hallmark, frontend-design, web-design-guidelines, brand-guidelines, theme-factory, find-animation-opportunities | `node pipelines/ui-refactor/scripts/inventory.mjs --run <id>` |
