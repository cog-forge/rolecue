# P8: Hand-off and loop

**Goal:** leave a clear trail and pick the next batch. **Output:** `work/<run-id>/handoff.md` (template: [handoff.md](../templates/handoff.md)).

## Steps
1. **Summarise the batch** in short bullets: findings fixed (IDs), systemic fixes and the shared components they touched, tokens changed, motion added, screens covered.
2. **Evidence:** before/after shots for the top changes at 360 and 1280, light and dark; gate report link.
3. **Honest status:** what was verified, what was not (browser? dark mode? 360 px?), deferred items with reason, new risks.
4. **Update the tracker:** set each screen in `screens.md` to `done`, `partial` or `deferred`.
5. **Compound output stays local.** Do not commit `work/`, `.sources/`, `docs/solutions`, `CONCEPTS.md`.
6. **PR (only on explicit yes):** use `.claude/pr-template.md`. Fill **Problem** for fix/refactor PRs only. No AI attribution lines. Conventional Commit scopes, for example `refactor(frontend): unify row actions in recruiter tables`.
7. **Next batch:** pick the next portal/screens from the backlog and restart at P1 (P2 and P3 are not repeated unless the owner changes direction).

## Suggested batch order
1. Shared primitives and workspace shell (systemic items)
2. Recruiter core: job postings, question bank, applications, capacity (WF-03)
3. Candidate core: interview setup, interview room, report, job board and apply
4. Admin: moderation, accounts, AI costs, audit
5. Public and auth: landing, pricing, login/register (brand surfaces, P2 allows more personality)
6. Settings, profile, billing, marketplace, avatar studio
