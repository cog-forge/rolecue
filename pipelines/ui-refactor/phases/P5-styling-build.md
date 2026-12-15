# P5: Styling and build

**Goal:** implement the approved design in the real stack, systemic fixes first.
**Skills:** `rolecue-ui` (mandatory entry), `rolecue-frontend`, ui-styling (adapted). **Output:** code, one batch per branch/PR.

## Before the first edit (every batch)
1. Read `frontend/UI-RULES.md`, `frontend/AGENTS.md`, `frontend/SKILL.md`.
2. Read the relevant guide in `frontend/node_modules/next/dist/docs/` before using any Next.js 16 API.
3. Run `rolecue-ui` steps 2-4 (shape, evidence, craft floor).
4. **Ask before** creating a branch, committing, pushing or opening a PR. Standing yes applies only to Jira Step 0 branches.

## Order of work
1. **Tokens** (done in P3).
2. **Shared primitives** (`components/ui`, shared `EmptyState`, `ErrorState`, `Skeleton`, status chip, row-action button, record popup shell). Fix the **systemic** P1 items here once.
3. **Layout shell** (workspace sidebar, header, page header, toolbar patterns).
4. **Screens of the batch**, core first, then secondary.
5. **Copy and i18n** for every new string in both `en` and `vi`.

## Styling rules (ui-styling, adapted to us)
- Tailwind v4 utilities and design tokens only (`bg-primary`, `text-muted-foreground`, `text-brand-primary-ink`). No feature-local CSS for ordinary styling.
- Compose existing shadcn/Radix primitives; do not rebuild Button, Input, Dialog, Sheet, Tabs, Select.
- Responsive mobile-first (`sm: md: lg:`), check 360/768/1280. Overlays: `min(…, 92vw)` and `dvh`.
- Dark mode through the same tokens, never a separate hand-tuned set per component.
- Status chips use tinted backgrounds (`bg-emerald-500/15 text-emerald-600` pattern) via the shared chip, not ad-hoc classes.
- Tables: `table-fixed`, explicit widths, `truncate` + `title`, sticky header, hover row, tabular numbers, virtualised when long.
- Clickable rows/cards: real link or button, `cursor-pointer`, hover bg, `focus-visible` ring, Enter/Space.
- Icon-only buttons: `aria-label` + tooltip. Row actions: icon + label + colour, destructive in red with confirm dialog.
- Primary action highlighted; selected/active tinted `bg-brand-primary/10`; dialog close button tinted.
- Data: TanStack Query with `staleTime`, optimistic updates only where safe, invalidate every related query after a setting change.
- No `transition-all`, no animating width/height/top/left; transform and opacity only.

## Batch loop
`implement → typecheck → touched-file Vitest → look in browser → next screen`. Keep commits small and scoped. Do not touch teammates' unrelated code.

## Done when
All committed findings of the batch are fixed or explicitly deferred with a reason, every one is listed in `changes.md`, and the code compiles. Then go to P6 (motion) and P7 (gate).

## Skipped from the source skill
`shadcn init/add` CLI flows, canvas posters, Vite setup (see [skills-map](../skills-map.md)).
