# R9: Verification gate

**Goal:** prove the batch is better, accessible, consistent and safe, with evidence a reviewer can check. If something was not verified, say so.
**Skills:** [skills/a11y-gate.md](../skills/a11y-gate.md) (adapted from wshobson `wcag-audit-patterns` and `screen-reader-testing`, owl `accessibility-test-plan`, `design-qa-checklist`, `heuristic-evaluation`, the axe-core Playwright README), plus ui-refactor's P7 lenses, impeccable `critique` and detector, uxpm pre-delivery checklist.
**Output:** `gate-report.md`, `a11y-after/`, `scan-after/`, `token-audit-after.md`, `heuristic-after.md`.

## Gate A: mechanical (automated)
```powershell
cd "c:\Users\Admin\Desktop\Graduation Thesis\ai-interview-practice"
node pipelines/ui-refactor/scripts/gate.mjs                       # touched files vs HEAD
node pipelines/ui-redesign/scripts/token-audit.mjs --label after --run <run>
cd frontend
./node_modules/.bin/tsc.exe --noEmit
bun run lint
bun run test <touched test files>                                  # CI runs the full suites
```
Also run the impeccable detector on touched files (see `rolecue-ui` gate). Treat findings as a to-do list; false positives are noted, not silenced.

## Gate B: accessibility (WCAG 2.2 AA)
1. **axe-core.** `node pipelines/ui-redesign/scripts/a11y-scan.mjs --routes <routes.json> --out work/<run>/a11y-after`. The batch passes only with **0 critical and 0 serious** and every moderate item fixed or deferred with a reason. Compare with `a11y-before/`.
2. **Keyboard path.** Without a mouse: reach the nav, open the command palette, complete the main task of each screen, open and close every overlay with Escape, check visible focus everywhere, no keyboard trap, logical focus order, focus returns to the trigger after a dialog closes.
3. **Screen reader pass.** At least NVDA with Firefox or Chrome on Windows for the 3 core journeys of the portal: landmarks, heading order, names of controls, live region announcements for toasts and async results, dialog and tab semantics. Write what was heard, not only "pass".
4. **Zoom and reflow.** 200 % and 400 % zoom, 320 px wide: no loss of content or function, no horizontal scroll outside data tables.
5. **Colour.** Contrast pairs from `language.md` re-measured in both themes; no meaning by colour alone (status chips also have text or icon); `prefers-reduced-motion` honoured.
6. **Not covered by us:** testing with people who use assistive technology daily. Say so in the report as a known gap.

## Gate C: user-visible (browser)
- `layout-scan.mjs` into `scan-after/` at 360 / 768 / 1280, light and dark, ok / error / loading. No S1, no unexplained S2.
- Each screen: normal, loading, empty, error, very long text, Vietnamese labels, 200 rows; hover, focus ring, Escape on overlays, no layout shift, popup sizes stable.
- Compare with `shots/before/` side by side and with the wireframes from R6.
- Targeted Playwright specs for touched flows only.

## Gate D: review lenses
1. **Heuristic evaluation** on the batch with Nielsen's 10, severity 0 to 4, **3 independent evaluators** (teammates), merge afterwards. Compare total severity points with R0's first pass.
2. **Design QA checklist:** visual accuracy against hi-fi, layout, interaction, content, accessibility.
3. **UI-RULES checklist** §1 to §10 plus 4b, 4c, 6b, 4d.
4. **Slop test and pre-emit self-critique** (from ui-refactor): no invented metrics, tokens locked, no re-drawn chrome, mobile floor, six-axis score each ≥ 3.
5. **Squint test** and side-by-side with the best existing screen.
6. **Domain rules:** WF-03 evidence privacy per role (recruiter-only scores and recordings, candidate status only), `FINAL_REVIEW_LOCKED` and `INTAKE_NOT_OPEN` states, no Admin wallet. The redesign must not make a hidden thing visible.

## Gate E: report
Fill [templates/handoff.md](../templates/handoff.md) section "Gate". List what was checked (one short line each), **what was not verified** (write "not visually verified" if no browser), open S2/S3 items, risks. A batch passes when Gate A is clean, Gate B has 0 critical and 0 serious, Gate C has no S1, and nothing S1 or S2 is open without owner agreement.

## Fail loop
Any failure returns to R8 with the finding ID. Re-run only the affected checks, then re-run Gate A.
