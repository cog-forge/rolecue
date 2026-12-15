# R0: Baseline and debt

**Goal:** know exactly what exists and how good it is, **in numbers**, before changing anything. The redesign scope comes from this phase, not from taste. This is also the "before" half of the thesis comparison.
**Sources:** `inventory.mjs`, `token-audit.mjs`, `a11y-scan.mjs`, `layout-scan.mjs` (from ui-refactor), owl `design-debt-audit`, owl `design-token-audit`, impeccable `audit`, uxpm `--domain ux`.
**Output:** `work/<run>/screens.md`, `metrics-before.md`, `debt-register.md`, `a11y-before/`, `scan-before/`, `token-audit-before.{md,json}`, `shots/before/`.

## Steps
1. **Inventory.** `node pipelines/ui-refactor/scripts/inventory.mjs --run <run>` lists every `page.tsx` (78 on 2026-12-13). Add three columns by hand: *traffic* (core / secondary / rare, by the journeys in `Core-Flows.md`), *owner feature* (F-xx from `AGENTS.md`), *reachable from nav?* (yes / only by link / orphan).
2. **Reuse, do not repeat.** If a `ui-refactor` run exists, link its audit and `changes.md`. Every deferred finding becomes an input to R2 (a structural cause often explains many findings).
3. **Token baseline.** `node pipelines/ui-redesign/scripts/token-audit.mjs --label before --run <run>`. Record colour token adoption %, palette classes, raw hex, arbitrary px values. Baseline on 2026-12-14: **69.5 %** colour token adoption.
4. **Accessibility baseline.** `scripts/a11y-scan.mjs` over each portal's routes (needs a throwaway test user per role; never real credentials). Save counts by impact.
5. **Layout baseline.** `layout-scan.mjs` at 360 / 768 / 1280, light and dark, with error and loading passes. Save the S1 / S2 counts.
6. **Screenshots.** One "before" screenshot per core screen at desktop and 360 px, so R10 can show side-by-side images.
7. **Structural facts.** For each portal write: number of top-level nav items, deepest click path to the 5 most frequent tasks, number of distinct page layouts (count by looking, group the 78 screens into templates), number of one-off components that duplicate a shadcn primitive.
8. **Debt register** (owl design-debt-audit). One row per issue: category (visual / structural / accessibility / documentation / implementation), severity, instances, effort L/M/H, **score = severity × frequency ÷ effort**. Structural debt rows decide R2 scope; accessibility rows decide R9 bars.
9. **Heuristic first pass** (30 minutes per portal, Nielsen's 10, severity 0-4) to seed R4's evaluation. Do not fix anything.
10. **Metrics sheet.** Fill [templates/metrics.md](../templates/metrics.md) "before" column (method line for every number).

## Done when
`metrics-before.md` has a value and a method for every metric, `debt-register.md` is ranked, and each portal has its structural facts. **No design work has started.**
