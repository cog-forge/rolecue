# R3: Flows and states

**Goal:** describe how people move through the product and what every screen shows in every situation, so wireframes are not drawn for the happy path only.
**Skill:** [skills/flows-and-states.md](../skills/flows-and-states.md) (adapted from owl `user-flow-diagram`, `state-machine`, `loading-states`, `error-handling-ux`, `feedback-patterns`, `onboarding-design`).
**Output:** `flows.md` (Mermaid), `state-matrix.md`, `feedback-rules.md`.

## Steps
1. **One flow per goal.** For each R1 journey draw a Mermaid flowchart: entry, screens, decisions, system steps, exits. Happy path first, then branches, then error and recovery paths. Label every arrow with its trigger.
2. **WF-03 and the failure matrix.** Cross-check the recruiter and candidate flows against `wf03_test_scenarios_matrix.md` and **N-6**: for each injected failure (AI, speech, payment, upload, email) the flow must show a visible state and a retry or exit. List them as flow branches so design cannot skip them.
3. **Locked and expired states.** Draw explicitly: intake not open (`INTAKE_NOT_OPEN`), final review locked (`FINAL_REVIEW_LOCKED`), 24 h deadline passed, slot consumed, account locked, listing pending moderation, not found for the wrong role (`404`, no leaking). Each gets a screen state, copy key and next action.
4. **State matrix per page type.** For each template (list, detail, wizard, form, dashboard, settings, record popup, interview room) fill the states: **loading, empty (first use), empty (no results), partial, populated, error (recoverable), error (fatal), forbidden, offline, locked, very long text, 200 rows**. State what the user sees, what they can do, and the copy key. This feeds R6.
5. **Wizards as state machines.** Every multi-step flow (new interview, job posting preparation, CV apply, funding) is written as states and transitions with the URL step (no Zustand for steps). Mark which transitions are reversible and where the commit point is.
6. **Loading rules.** Under 100 ms nothing; 100 ms to 1 s skeleton or subtle change; 1 to 10 s clear loading with real progress where known; over 10 s detailed progress and a way to leave. No fake progress (rule 5 of README). Skeletons must match the final layout to avoid layout shift.
7. **Feedback hierarchy.** Inline and contextual first, then component, then page-level banner or toast, then system-level. Define which events use which (save, delete, payment, AI done, deadline close). Destructive actions get confirmation with the object's name.
8. **Error message format.** What happened, why (if useful), what to do. Map API error codes to copy keys (en + vi). Errors never blame the user and never show raw codes without a human sentence.
9. **First-use and empty states.** Each portal's first session: what is the first screen, what is the single next action. Empty states double as onboarding (icon, one sentence, one highlighted action). No fake sample data.
10. **Time-based UI.** Countdown or deadline displays (24 h window, interview timer) need: format, timezone handling, what happens at zero, what happens when the tab sleeps.

## Done when
Every R1 journey has a flow, every template has a filled state matrix, every WF-03 failure from N-6 appears as a branch with a screen state, and error and loading rules are written.
