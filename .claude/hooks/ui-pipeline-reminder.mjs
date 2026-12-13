// Reminds the agent to run the rolecue-ui pipeline before editing UI files.
let raw = "";
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  try {
    const p = (JSON.parse(raw).tool_input?.file_path || "").replace(/\\/g, "/");
    if (/frontend\/src\/.*\.(tsx|css)$/.test(p)) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          additionalContext:
            "UI file edit: follow the rolecue-ui pipeline (.claude/skills/rolecue-ui/SKILL.md) - shape (impeccable), evidence (ui-ux-pro-max search), craft floor, then gate before done.",
        },
      }));
    }
  } catch {}
});
