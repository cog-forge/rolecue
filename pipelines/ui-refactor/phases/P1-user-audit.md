# P1: User-perspective audit

**Goal:** a ranked backlog of problems as a real user feels them. **Read-only: no code edits in this phase.**
**Skills:** hallmark `audit`, web-design-guidelines, impeccable `audit`/`critique` (via `rolecue-ui`), ui-ux-pro-max `--domain ux`.
**Output:** `work/<run-id>/audit-<portal>.md` (template: [journey-audit.md](../templates/journey-audit.md)).

## Steps

1. **Pick the batch** (one portal, core screens first) from `screens.md`.
2. **Walk each journey as the persona**, not file by file. For each journey write the steps a person takes and note, at each step:
   - Can they tell where they are and what the **one primary action** is? (`UI-RULES` §6)
   - Do clickable things look and act clickable? (§2)
   - Does anything jump, resize or overlap? (§3)
   - Can they leave every overlay at any time? (§4)
   - Do all five data states exist (loading, empty, error+retry, partial, normal)? (§7)
   - Is the next step after success obvious? Are errors explained in plain words next to the field?
   - Are important numbers and states **coloured**, not grey? (§6b)
   - Is it usable by keyboard, at 360 px, and in both themes?
3. **Run three lenses over the same screens** and merge duplicates:
   | Lens | How | Output style |
   |---|---|---|
   | Hallmark audit | Read the screen code, score against its anti-pattern list (invented metrics, re-drawn chrome, token improvisation, templated rhythm, mobile floor 320/375/414/768) | ranked punch list |
   | Web Interface Guidelines | Apply the pinned upstream `command.md` rules to the touched `.tsx` files | terse `file:line` findings |
   | Layout skill + browser scan | [layout-design](../skills/layout-design.md): spatial thesis per screen and `scripts/layout-scan.mjs` over all routes (see [P4b](P4b-layout.md)) | squint-test notes and scan findings |
   | impeccable audit + ui-ux-pro-max ux | `rolecue-ui` step 2-3: run the detector on the folder; query `search.py "<concern>" --domain ux` once per distinct concern | rule IDs cited |
4. **Write each finding** in one line: `UX-<portal>-<n> | S1/S2/S3 | screen | persona + goal | what went wrong | evidence (shot or file:line) | rule`.
   - **S1** blocks or misleads a task (hidden action, no error shown, overlay can't close, data loss).
   - **S2** slows the user (unclear hierarchy, grey key action, layout shift, missing empty state).
   - **S3** polish (spacing, alignment, icon consistency, copy).
5. **Cross-screen patterns.** Group repeated problems (for example "row actions are bare grey text in 6 tables") into one **systemic** item. Systemic items are fixed once in a shared component in P5, not per screen.
6. **Rank** by `severity × number of screens × journey frequency`. The whole verified list is the committed scope; ranking only sets the order of work.

## Done when
- `audit-<portal>.md` has journeys, findings with IDs and the systemic list.
- Every finding is verified against code or data before it is committed to scope (a finding caused by seed data or a heuristic false positive is recorded as such). No owner sign-off is needed; all verified findings go to P5.

## Never
- Fix while auditing. Judge "taste" without citing a rule or evidence. Report a finding you did not see or read.
