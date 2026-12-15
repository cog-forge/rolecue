# P7: Review gate

**Goal:** prove the batch is correct, accessible, consistent and good looking before it is called done.
**Skills:** web-design-guidelines, hallmark slop test and self-critique, ui-ux-pro-max checklist, impeccable audit/detector, Playwright. **Output:** `work/<run-id>/gate-<portal>.md` (template: [review-gate.md](../templates/review-gate.md)).

## Gate A: mechanical (automated)
```powershell
node pipelines/ui-refactor/scripts/gate.mjs              # changed files vs HEAD
cd frontend
./node_modules/.bin/tsc.exe --noEmit
bun run lint
bun run test <touched test files>        # CI runs the full suites; do not run the whole suite locally
```
`gate.mjs` flags: raw hex or Tailwind palette colours used as brand, `transition-all`, `outline-none` without `focus-visible`, `onClick` on `div`/`span`/`tr` without role or link, icon-only `Button` without `aria-label`, hard-coded user-visible strings, `<img>` without `alt`, inline `style` colours, fixed `h-[...px]` on dialogs without `min(`. Treat findings as a to-do list; false positives are noted, not silenced.
Also run the impeccable detector on touched files (`rolecue-ui` gate).

## Gate B: user-visible (browser, three widths, light and dark)
For each batch screen: 360 / 768 / 1280; states normal, loading, empty, error, very long text, 200 rows; hover, focus ring, keyboard path, Escape on overlays, no layout shift, no horizontal scroll outside data tables. Compare with the P0 "before" shots and the P4 boards. Targeted Playwright specs for touched flows only (CI runs the rest). Re-run `scripts/layout-scan.mjs` into `scan-after/` and compare with `scan-before/` (see [P4b](P4b-layout.md)).

## Gate C: review lenses
1. **Web Interface Guidelines**: run the pinned rules over touched `.tsx`; output `file:line` findings; fix all.
2. **Hallmark slop test** (relevant gates): no invented metrics, tokens locked (no improvised colours/fonts), no re-drawn chrome, mobile floor, no single-word-accent headline tell. Run its **pre-emit self-critique** and score 1-5 on Philosophy, Hierarchy, Execution, Specificity, Restraint, Variety; any score under 3 triggers a revision.
3. **UI-RULES checklist** (§1-§10): library first, clickable, stable layout, closable overlays, record popup, row actions, responsive, one primary action, highlight, five states, tokens and contrast, i18n en+vi.
4. **Squint test** and side-by-side with the best existing screen.
5. **Brand check** against `direction.md` and `theme.md`.

## Gate D: report
Fill the template: what was checked (one short line each), what was **not** verified (say "not visually verified" if no browser), open S2/S3 items, risks. A batch passes when: Gate A clean, no S1 or S2 left open without owner agreement, Gate B done or honestly marked not done.

## Fail loop
Any failure returns to P5 with the finding ID. Re-run only the affected checks, then re-run Gate A.
