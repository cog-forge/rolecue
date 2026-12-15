# Skill: flows and states (adapted for RoleCue)

Adapted from owl `user-flow-diagram`, `state-machine`, `loading-states`, `error-handling-ux`, `feedback-patterns`, `onboarding-design`. Used in R3 and R6.

## Flows
- One flow per goal. Happy path first, then branches, then error and recovery. Label every arrow with its trigger. Mark system steps (async, background) differently from user steps.
- Draw in Mermaid so the file diffs in git.
- RoleCue flows must include the failure branches from **N-6** (AI, speech, payment, upload, email) and the locked states (`INTAKE_NOT_OPEN`, `FINAL_REVIEW_LOCKED`, 24 h deadline passed, account locked).

## State vocabulary (use these words everywhere)
`idle, loading, empty-first-use, empty-no-results, partial, populated, error-recoverable, error-fatal, forbidden (404 for the wrong role, no leaking), offline, locked, expired, saving, saved, conflict`. The old rule "five states" in `UI-RULES` §7 is the minimum, not the maximum.

## Wizards as state machines
Steps in the URL, not in Zustand. Each transition says: allowed from which state, reversible or not, what is saved, where the commit point is (for example consuming a funded slot on the first interview start, never on CV approval). The interview machine in `features/interview/machine/` stays pure.

## Loading
| Duration | Pattern |
|---|---|
| < 100 ms | nothing |
| 100 ms to 1 s | subtle change or skeleton |
| 1 to 10 s | skeleton or spinner with real progress when known |
| > 10 s | detailed progress, estimate, a way to leave |
Skeletons match the final layout so nothing jumps. No fake progress.

## Errors: prevention, detection, communication, recovery
Prevent (constraints, confirmations naming the object), detect early (validate on blur), say **what happened, why if useful, what to do**, and always provide the next step (retry, edit, contact, go back). Map each API error code to a copy key in en and vi.

## Feedback order
Inline and contextual, then component, then page-level (banner or toast), then system-level. Destructive actions confirm with the object name; success of frequent actions is quiet; async completion (AI report ready) is announced to screen readers through a live region.

## Empty states are onboarding
Icon or small illustration, one sentence, one highlighted action. Never fake data.

## Skipped
XState or other state libraries, product tours, demo data, push and email channel design.
