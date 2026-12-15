# R10: Hand-off and measure

**Goal:** show what the redesign changed and bought, with the same measurements as R0, and leave the next person a clear backlog. This is the thesis evidence phase.
**Sources:** owl `usability-test-plan`, `design-debt-audit`, SUS questionnaire, [templates/metrics.md](../templates/metrics.md), [templates/usability-test.md](../templates/usability-test.md), [templates/handoff.md](../templates/handoff.md).
**Output:** `metrics-after.md`, `usability-results.md`, `handoff.md`, `defense-notes.md`, updated `debt-register.md`.

## Steps
1. **Re-measure every R0 metric** with the same method and the same routes. Put before and after in one table with the absolute and relative change. If a number got worse, say so and why.
2. **Task study (small, honest).** Pick 6 tasks (2 per main portal). Run each on the old build (a checkout of the pre-redesign commit or the screenshots flow) and the new build with the same participants, order counterbalanced. Record success, time, number of clicks, errors. Minimum 5 participants; report n and that it is a small sample, never a percentage without n.
3. **SUS.** After the new build, 10 questions per participant (n ≥ 5), compute the score, report with n. Do not compare to published benchmarks as proof; say what it indicates.
4. **Think-aloud notes.** Two or three quotes per task, verbatim, with the participant ID, never invented.
5. **Heuristic delta.** R0 first-pass severity points vs R9 `heuristic-after.md`.
6. **Debt register.** Close resolved rows, move new findings in, mark `deferred` with owner and reason.
7. **Decision log audit.** Every `RD-<n>` has a status: shipped, partial, reversed, blocked by `RC-<n>`. Rule-change requests are listed for the owner.
8. **Hand-off** (template): what changed per portal, new templates and components, token changes, routes moved with their redirects, what was not verified, known gaps (no testing with assistive-technology users, small samples), recommended next run.
9. **Defence notes.** For the thesis: 8 to 12 likely questions with short answers backed by a document in this folder (for example "Why a sidebar and not a top bar?" → `RD-3`, criteria, first-click result; "How do you know it is more accessible?" → axe counts before and after plus the screen reader log; "How did you avoid bias?" → criteria written before comparison, rejected concepts kept, n reported).
10. **Next-run loop.** Re-run `inventory.mjs`, so new pages enter the register. Repeat R9 on a schedule or before releases.

## Done when
Before and after exist for every metric with methods, the task study and SUS have n and raw data, the decision log is closed out, and `handoff.md` and `defense-notes.md` are written.
