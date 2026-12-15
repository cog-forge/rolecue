# UI fixing pipeline

How a reported UI bug goes from a Discord message to a merged fix, with **before and after proof for every bug**.

Feedback comes from `#ui-fixing` (read it with the exporter, see `reference-discord-export`); results are pushed to
`#ui-fixing-results` (channel `1582335146370138122`).

## Steps, per bug

1. **Understand** the report (text and screenshot). Find the cause in code, not just the symptom.
2. **Capture BEFORE and AFTER from one scenario.** Write `scenarios/<bug>.mjs` (page path, viewport, the mocked API
   data, optional steps such as opening a dialog, and a CSS/XPath selector to crop to the broken component). Then:
   `node pipelines/ui-fixing/scripts/compare.mjs pipelines/ui-fixing/scenarios/<bug>.mjs`
   It loads the same page with the same mocked API on two running apps and writes `work/<bug>/before.png` and
   `after.png`. No backend or database is needed.
   - **after** = your branch: `cd frontend && bun run dev` (port 3002).
   - **before** = the base commit in a worktree: `git worktree add ../ui-before <base-sha>`, copy `frontend/.env`,
     junction `frontend/node_modules`, then `bun x next dev --webpack --hostname 127.0.0.1 --port 3003`.
     Remove the junction with `rmdir` (not a recursive delete) before `git worktree remove`.
   - For a one-off page that needs no login (for example the landing page), `scripts/shoot.mjs` is enough, and the
     "before" can be taken by putting the old code back temporarily.
3. **Fix** following `frontend/UI-RULES.md`. Keep each bug's fix in its own commit so it can be reviewed alone.
4. **Look at both pictures** before writing anything. A picture that does not show the bug is not proof.
5. **Write the bug file**: copy `templates/bug.example.json` to `work/<bug>/bug.json` and fill in the title, what the
   user saw, the cause, the fix, and one caption per picture. Look at both pictures first; the captions must say
   what is really in them.
6. **Post it**, one bug, one message:
   `node pipelines/ui-fixing/scripts/post-bug.mjs work/<bug>/bug.json` (add `--dry-run` to preview the text).
   The message has the description, the BEFORE picture and the AFTER picture, in that order.
7. Open or update the PR, and link the posted message in it if useful.

## Rules

- One bug per message. Do not bundle several bugs into one post.
- The pictures are real captures from the running app. The API data is mocked (the same in both pictures), so say so: set `"mock": true` in the bug file. State the viewport in the caption if it matters.
- Both pictures use the same page state so the difference is the fix, not the data.
- The bot token is read from `secrets/discord-token.txt`; never print it or commit it. `work/` stays local.
- If a bug cannot be shown in a picture (a 500 from the API, a validation message), say so in the message and
  attach the request/response or the UI state that proves it instead.

## Files

| Path | Purpose |
|---|---|
| `scripts/shoot.mjs` | Screenshot a URL (viewport, element, dark mode) with the local Chrome or Edge |
| `scripts/compare.mjs` | Capture the same mocked page on the unfixed and the fixed app: `before.png` + `after.png` |
| `scenarios/` | One scenario per bug, plus `_qbank.mjs` and `_posting-bank.mjs` shared API mocks |
| `scripts/post-bug.mjs` | Post one bug (text + before + after) to the results channel |
| `templates/bug.example.json` | Starting point for a bug file |
