# P4b: Layout design

**Goal:** fix structure (reading order, grouping, rhythm, adaptation) before styling details, using the [layout skill](../skills/layout-design.md).
**Skills:** layout-design (adapted from impeccable `layout.md`), ui-ux-pro-max `ux`. **Output:** `work/<run-id>/layout.md` and `work/<run-id>/scan-before/`.

## Steps
1. For every screen of the batch write the **spatial thesis** (task path, lead, groups, density, adaptation) in `layout.md`.
2. Run the mechanical scan (`scripts/layout-scan.mjs`) on all routes. It is the layout evidence for P1 and the regression check after P5.
3. Review the screenshots the scan saved at 360 / 768 / 1280, light and dark, ok / error / loading. Apply the squint test and the rules of the skill; add every problem to the backlog with an ID.
4. Fix systemic layout problems once in a shared component (page header, banner, table frame, tab strip), then per-screen ones.
5. Re-run the scan into `scan-after/` and compare. Every remaining finding is fixed, deferred with a reason, or recorded as a false positive.

## Done when
`layout.md` has a thesis per screen, `scan-after/findings.md` has no S1 and no unexplained S2, and `changes.md` lists the layout fixes.
