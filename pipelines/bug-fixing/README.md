# Bug fixing pipeline

How a reported bug goes from a Discord message to a merged fix: **claim** it with a heart, fix it, post **before and after proof** for a UI bug, reply `DONE`. One message is one bug. Take them one at a time, oldest first.

## Where bugs come from

| Source | Channel id | What a report looks like |
|---|---|---|
| `#ui-fixing` | `1581572879802433636` | Free text, usually with a screenshot |
| `#bug` | look it up with the exporter's `channels` command | Free text, usually with a screenshot |
| Bug channel fed by [bug-report](../bug-report/README.md) | `1582571329452904530` | One message per bug: description, steps, expected, proposed fix, notes, pictures |

Read them with DiscordChatExporter and the bot token, and export again before starting so new messages are included.
A message with a heart is being fixed by someone: leave it alone. A message that already has a `DONE` reply is finished. Results are pushed to `#ui-fixing-results`
(channel `1582335146370138122`), and each finished report gets a `DONE` reply.

## Steps, per bug

0. **Claim it** before reading further into it:
   `node pipelines/bug-fixing/scripts/claim.mjs <message link>` (add `--dry-run` to only check).
   It puts a heart on the message. Exit code 3 means the message already has a heart or a `DONE` reply: skip that bug
   and take the next one. `work/claims.json` records which hearts are yours. Leave the heart on after `DONE`.

1. **Understand** the report (text and screenshot). Find the cause in code, not just the symptom.
   For a bug-report message:
   - `Mong đợi` (expected) is what the fix must achieve. `Đề xuất sửa` (proposed fix) is a suggestion: check it
     against the code and choose better if there is a better way.
   - A cause in `Ghi chú` (notes) marked as read from code, not reproduced, is a guess. Reproduce it first.
   - **Reproduce every bug on the running app before changing code**, with the report's own steps, and write down
     what you saw (`verify.before`). Use `ce-debug` (compound-engineering) to trace the root cause, and check every
     caller: the same rule may live in another handler, on another AI route, or in both server and form.
   - `Mong đợi` marked "team chốt" is a decision still open. Ask before changing behaviour.
   - Its pictures show the bug but are not the BEFORE picture: step 2 takes that with the same data as AFTER.
2. **Capture BEFORE and AFTER from one scenario** (UI bugs only; a bug in behaviour or data gets a test instead, then goes straight to step 7). Write `scenarios/<bug>.mjs` (page path, viewport, the mocked API
   data, optional steps such as opening a dialog, and a CSS/XPath selector to crop to the broken component). Then:
   `node pipelines/bug-fixing/scripts/compare.mjs pipelines/bug-fixing/scenarios/<bug>.mjs`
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
   `node pipelines/bug-fixing/scripts/post-bug.mjs pipelines/bug-fixing/work/<bug>/bug.json` (add `--dry-run` to
   preview the text). The message has the description, the BEFORE picture and the AFTER picture, in that order.
   It prints the message link and writes `posted.json`, which blocks a second post (`--force` overrides).
6b. **Verify on the running app.** Restart what changed (check the API process is not a stale build), run the same
   steps as in step 1 and record the result in `verify.after`. A passing unit test is not enough: PR #317 had two
   tested fixes that never ran in the app. Review the diff with `ce-code-review`. If the cause was not obvious,
   record it with `ce-compound` (`docs/solutions/`, committed with the fix; the repository is public, so say what to check, not how to exploit it)
   and search there before the next fix.
6c. **Check for regressions** and record it in `verify.regression`:
   - the tests of every package and folder you touched, and the type check and lint of the frontend if it changed;
   - every other screen and role that uses the changed function (grep its callers), with the normal valid input still
     accepted: a stricter rule must not refuse good data, including data already in the database;
   - older bugs marked `DONE` in the same area, and each lesson in `docs/solutions/` that touches it.
7. **Reply `DONE` to the report.** `reply-done.mjs` refuses without the `verify` record. Put the link of each message that reported the bug (right-click > Copy Message
   Link) in `"source"` in `bug.json` (for a bug-report bug, the `link` in its `posted.json` if you have it), then:
   `node pipelines/bug-fixing/scripts/reply-done.mjs pipelines/bug-fixing/work/<bug>/bug.json` (add `--dry-run` to list the targets).
   A finished item without pictures still needs a `bug.json` with `source` and `verify`. A message that already has the
   bot's `DONE` is skipped. Reply only when **everything** in that message is finished: not for a bug that was only
   explained, left out or half fixed. The bot needs View Channel, Read Message History and Send Messages there.
7b. **Before the batch is called finished**, run `/code-review` on the whole branch, fix what is real, and record
   the non-obvious failure patterns with `ce-compound` (`docs/solutions/`).
8. Open or update the PR (all bugs of one run go in one PR), and link the posted messages in it if useful.

Run every command from the repository root.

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
| `scripts/claim.mjs` | Heart the message that reports a bug, unless someone else already did |
| `scripts/shoot.mjs` | Screenshot a URL (viewport, element, dark mode) with the local Chrome or Edge |
| `scripts/compare.mjs` | Capture the same mocked page on the unfixed and the fixed app: `before.png` + `after.png` |
| `scenarios/` | One scenario per bug, plus `_qbank.mjs` and `_posting-bank.mjs` shared API mocks |
| `scripts/post-bug.mjs` | Post one bug (text + before + after) to the results channel |
| `scripts/reply-done.mjs` | Reply `DONE` to the messages that reported a finished bug |
| `templates/bug.example.json` | Starting point for a bug file |
