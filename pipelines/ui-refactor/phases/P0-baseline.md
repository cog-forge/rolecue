# P0: Baseline

**Goal:** know exactly which screens exist and how they look today, before judging anything.
**Input:** the repo. **Output:** `work/<run-id>/screens.md` and `work/<run-id>/shots/`.

## Steps

1. **Create the run and inventory.**
   `node pipelines/ui-refactor/scripts/inventory.mjs --run <run-id>`
   It lists every `page.tsx` under `frontend/src/app`, groups it by portal (Public, Auth, Candidate, Recruiter, Admin, Shared) and writes a table with columns: route, portal, feature folder, persona, status (`todo`).
2. **Assign personas and journeys.** Fill the persona column from `AGENTS.md` WF list:
   - **Candidate**: practise a JD interview, read report, apply with CV, complete recorded interview, buy coins/avatars.
   - **Recruiter**: write Job Posting, question bank, fund slots, screen CVs, final decision.
   - **Admin**: moderate postings and avatars, accounts, AI costs, audit.
   - **Visitor**: landing, pricing, sign-up.
3. **Rank by traffic and risk.** Mark each screen `core` (used in a main journey), `secondary`, or `rare`. Batches (P1-P7) start with `core` screens of one portal.
4. **Capture the "before".** With the app running (`.\pipelines\local-dev\start.ps1`), capture each batch screen at **360, 768, 1280** px in **light and dark**, in states: normal, loading, empty, error, long text, 200 rows. Use Playwright (`frontend/tests/e2e`) or the browser. Save as `shots/<route-slug>-<width>-<theme>.png`.
   - `/state-preview` already renders the shared Empty/Error/Skeleton states; reuse it.
   - If no browser is available, write **"not visually verified"** in `screens.md` and continue code-only (P1 findings must then cite `file:line`).
5. **Record the token baseline.** Copy the current `--brand-*`, radius, font and shadow variables from `frontend/src/app/globals.css` into `screens.md` under "Token baseline" so P3 can show a diff.

## Done when
- Every route is in `screens.md` with portal, persona and priority.
- The first batch has before-shots (or the "not visually verified" note).
