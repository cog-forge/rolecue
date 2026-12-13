# Skill: concepts and decision (adapted for RoleCue)

Adapted from owl `parallel-concepts`, `concept-selection`, `design-critique`, `heuristic-evaluation`. Used in R4.

## Rules
1. **Write the question and the criteria before any sketch.** Criteria written after the options describe the option you already liked.
2. **Each criterion can fail a concept** and is marked threshold or trade-off. Weak: "feels modern". Strong: "reaches the top 5 recruiter tasks in ≤ 2 clicks".
3. **Concepts differ on behaviour** (sequence, unit of interaction, division of labour, entry point, commitment point). Two concepts with the same steps and different styling are one concept.
4. **Equal fidelity.** A polished option beats a rough one on presentation alone.
5. **Hold the visual language constant** so the variable under test is isolated.
6. **No strawmen, no padding.** If you cannot say what a concept tests that the others do not, drop it. If you would refuse to ship it, it is not an option.
7. **Evidence over volume.** A concept loses on a test result, a constraint or a stated criterion, not on how many people disliked it.
8. **Name what the winner costs** and what would reverse the decision.
9. **Never graft features from losers onto the winner.**
10. **A split result is a priority conflict.** Escalate it as an open question; do not average.
11. **Keep the losers** with: what it tested, what it lost on, what would bring it back.

## Critique format
Intent (what the design tries to do), observation (what is there), impact (on which persona and job), suggestion. Critique and decision are separate steps.

## Evaluation kit
Nielsen's 10 heuristics with severity 0 to 4 (3 independent evaluators, then merge), first-click test on a navigation sketch, task walk (count clicks and decisions), feasibility count (new components).

## RoleCue-specific thresholds worth reusing
No horizontal scroll at 360 px outside data tables; AA contrast in both themes; popup and layout stability (`UI-RULES` §3, §4); privacy per role unchanged; reuse of existing primitives.

## Skipped
A/B testing hand-off (no production traffic), facilitation scripts for large meetings.
