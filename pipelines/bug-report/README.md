# Bug report pipeline

Pushes an **open** bug, with picture evidence, to the team's bug channel (`1582571329452904530`) so a member can
fix it. Once it is fixed, the before/after proof goes through [bug-fixing](../bug-fixing/README.md).

## Steps

1. Create `work/<bug>/` and put the screenshots in it.
2. Copy `templates/bug.example.json` to `work/<bug>/bug.json` and fill it in.
3. Preview: `node pipelines/bug-report/scripts/report-bug.mjs pipelines/bug-report/work/<bug>/bug.json --dry-run`
4. Post: run the same command without `--dry-run`. It prints the message link and writes `posted.json`, which
   blocks a second post of the same bug (`--force` overrides).
5. When it is fixed, put that link in `"source"` of the bug-fixing `bug.json` so `reply-done.mjs` answers `DONE`.

## Rules

- One bug per message. Required: `title`, `description`, `expected`, `proposedFix`, 1 to 10 `images`.
- `proposedFix` says concretely what to change and where. It is a suggestion; the fixer may choose better.
- Check every screenshot before posting: no passwords, tokens or real users' personal data.
- Say what was observed; mark a cause taken from reading code and not reproduced as such.
- The bot token is read from `../secrets/discord-token.txt` (outside the repo) or `DISCORD_TOKEN`. Never commit it.
  The bot needs View Channel, Send Messages and Attach Files in the channel. `work/` stays local.
