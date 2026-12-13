# R4: Concepts and decision

**Goal:** choose the product shell and the key page structures by comparing **genuinely different** options against criteria fixed in advance, and keep the reasons.
**Skill:** [skills/concept-decision.md](../skills/concept-decision.md) (adapted from owl `parallel-concepts`, `concept-selection`, `design-critique`, `heuristic-evaluation`).
**Output:** `concepts/<topic>-A|B|C.md`, `decisions.md` (log of `RD-<n>`).

## What gets a concept round
Only decisions that are expensive to reverse:
1. **App shell per portal**: sidebar vs top bar vs hybrid; collapsed rail on small desktop; drawer vs bottom bar at 360 px; where wallet, notifications, language, theme and account live.
2. **Record opening pattern**: centred popup (current `UI-RULES` §4b), side peek, or full page for each record type. (Changing this is a rule-change request.)
3. **List pattern** for the heaviest lists (postings, applications, question bank, users): table, board, or list with preview pane.
4. **Dashboard pattern** per portal: what is the first screen and what is its single next action.
5. **Interview room layout** (candidate): avatar, transcript, controls, timer, pre-flight.
6. **Wizard pattern** for new interview and job posting preparation: stepper, single long page with anchors, or guided cards.

Everything else follows the winning shell and templates and needs no round.

## Steps
1. **Write the question** the round must answer, in one sentence, and the personas and jobs it serves (R1).
2. **Write the criteria first**, before sketching. Each criterion must be able to fail a concept, and is marked **threshold** (fail = out) or **trade-off** (weighed). Examples of strong criteria: "reaches the 5 most frequent recruiter tasks in ≤ 2 clicks", "works at 360 px without horizontal scroll", "uses only primitives already in `components/ui` or one documented new one", "keeps the final-decision lock visible", "passes AA contrast in both themes".
3. **Three concepts, differing on behaviour** (sequence, unit of interaction, division of labour, entry point, commitment point), not on looks. Hold the visual language constant (use current tokens). Equal fidelity: grey wireframes for all (see R6 template) or the same level of detail for all. No strawmen: if you would refuse to build it, it is not a concept.
4. **Critique** each concept in the format intent, observation, impact, suggestion. Separate critique from the decision.
5. **Evaluate**
   - Heuristic evaluation with Nielsen's 10, severity 0-4, at least 3 evaluators working independently, then merged.
   - First-click test of the nav sketch (R2 task list), n and success rate recorded.
   - Task walk: count clicks and decisions for the top 5 tasks per concept.
   - Cheapest feasibility check: which components exist, which are new, estimated size of R8.
6. **Decide.** Apply thresholds, then trade-offs. If two concepts each win different criteria, the **priorities** conflict: write which priority wins and why, do not blend. **Never graft features from losers onto the winner.**
7. **Record `RD-<n>`** with: the question, criteria, concepts, scores or findings, winner, **what the winner costs**, what would make us revisit, and for each loser: what it tested, what it lost on, what would bring it back. Keep the concept files.
8. **Rule-change requests.** If the winner needs a change to `UI-RULES.md` (for example side peek instead of a popup), write `RC-<n>`, keep the old rule in force and mark the affected screens `blocked by RC-<n>` in R8 until the owner decides.

## Done when
Each round has a decision record with criteria that predate the comparison, at least three concepts, evidence beyond opinion, a stated cost of the winner, and recorded reasons for each loser.
