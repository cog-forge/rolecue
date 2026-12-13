# Metrics (run <run-id>)

Every number has a **method line** (command, route set, participants). Same method before and after.

| # | Metric | Method | Before (R0) | After (R10) | Change |
|---|---|---|---|---|---|
| M1 | Colour token adoption % | `token-audit.mjs` | 69.5 % (2026-12-14) | | |
| M2 | Palette classes, raw hex classes and literals | `token-audit.mjs` | 1012 / 212 / 71 | | |
| M3 | Arbitrary `[NNpx]` values | `token-audit.mjs` | 239 | | |
| M4 | axe critical / serious / moderate / minor | `a11y-scan.mjs` over routes list | | | |
| M5 | Layout scan S1 / S2 | `layout-scan.mjs` | | | |
| M6 | Top-level nav items per portal | count | | | |
| M7 | Distinct page layouts (templates) | count by grouping | | | |
| M8 | Orphan pages (not reachable from nav) | R0 step 1 | | | |
| M9 | Clicks to the 5 most frequent tasks per portal | task walk | | | |
| M10 | Task success and time (n = ) | usability test | | | |
| M11 | SUS (n = ) | questionnaire | | | |
| M12 | Heuristic severity points (3 evaluators) | heuristic eval | | | |
| M13 | Lighthouse accessibility and performance on 5 key pages | Lighthouse in Chromium, throttling stated | | | |
| M14 | Debt register rows open (critical / moderate / minor) | register | | | |
| M15 | Duplicated one-off components replaced by primitives | R7 component map | | | |

Interpretation: what moved, what did not, what got worse, and what the numbers cannot show.
