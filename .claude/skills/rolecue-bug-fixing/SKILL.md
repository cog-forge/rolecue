---
name: rolecue-bug-fixing
description: Fix RoleCue bugs reported in the Discord bug channel so they do not come back. Use when asked to fix bugs, "fix bug trong channel", work through reported bugs, or reply DONE. Wraps pipelines/bug-fixing with the compound-engineering steps.
---

# Fixing RoleCue bugs with compound engineering

[pipelines/bug-fixing/README.md](../../../pipelines/bug-fixing/README.md) holds the commands (claim, pictures,
post, `DONE`). This is the order of work. Reply to the user in Vietnamese.

## Before the first fix

- Read every file in `docs/solutions/`. A matching lesson is the first hypothesis and its checks are part of the test.
- Refetch the channel, claim each bug you take, skip hearted ones.
- Group bugs that share a rule or a file. One commit per bug or per shared rule.
- A product rule the code and specs do not settle is the user's call: ask once, all such questions together.

## Per bug

1. **Reproduce** on the running app with the report's own steps. Write the observed result down (`verify.before`).
2. **Root cause** with `ce-debug`. Grep every caller of the rule: other handler, restore and bulk paths, the
   legacy `LLM_*` AI route, form and server.
3. **Test first:** a failing test where existing coverage owns the behaviour, then the fix.
4. **Reproduce again** after checking the API is not serving a stale build (`verify.after`). Restore test data.
5. **Regression check** (`verify.regression`): tests of touched packages; every caller of the changed function; a
   normal valid input and existing data still pass; older `DONE` bugs in the area and matching lessons re-run.
6. Not reproducible or not checkable in the app: say so, do not reply `DONE`.

## After the batch

1. Before calling the batch finished, run `/code-review` on the whole branch diff; fix what is real and re-run the
   affected checks.
2. `ce-compound` for each non-obvious failure *pattern* (update an existing lesson first). The repository is
   public: write what to check, not how to exploit it.
3. Push all fixes to one pull request, wait for CI, merge only when the user asks.
4. Reply `DONE` with `reply-done.mjs` (needs the `verify` record) only after the fix is merged.
