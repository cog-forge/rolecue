# Agent instructions

For every AI coding agent working in this repository. `frontend/AGENTS.md` adds the frontend rules.

## Fixing bugs: a fixed bug must not come back

Follow [pipelines/bug-fixing/README.md](pipelines/bug-fixing/README.md) and the `rolecue-bug-fixing` skill (`.claude/skills/rolecue-bug-fixing/SKILL.md`).

1. Search `docs/solutions/` first, then reproduce the bug **on the running app** with the report's own steps.
2. Find the root cause and every other path with the same rule: another handler, the legacy `LLM_*` AI route,
   both the server and the form.
3. Fix, add a regression test, then **run the same steps again on the running app**. A passing unit test alone
   never justifies "done".
4. Check for regressions (touched tests, every caller, valid input and existing data, older bugs in the area).
   Review the diff, and record a non-obvious cause in `docs/solutions/`.
5. Only then reply `DONE`. `reply-done.mjs` refuses without the `verify` record. If it could not be checked in
   the app, say "not verified".

## Compound Engineering plugin

The steps above use [compound-engineering](https://github.com/EveryInc/compound-engineering-plugin):
`ce-debug` (root cause), `ce-code-review` (review), `ce-compound` (write `docs/solutions/`).

- **Claude Code**: declared in `.claude/settings.json`; accept the prompt when you trust the folder, or run
  `/plugin marketplace add EveryInc/compound-engineering-plugin` then `/plugin install compound-engineering`.
- **Codex CLI**: `codex plugin marketplace add EveryInc/compound-engineering-plugin` then
  `codex plugin add compound-engineering@compound-engineering-plugin`.
- **Cursor**: `/add-plugin compound-engineering` in Agent chat.
- **No plugin**: do the same steps by hand. The rules above still apply.

Never put secrets, tokens or personal data in `docs/solutions/`.

## QA reviews

Read `docs/solutions/` before testing and run each lesson that touches the area. After the review, record new
failure patterns there with `ce-compound` and open a pull request; merge only when the user asks. The repository is public: lessons say what
to check, never which bugs are still open.
