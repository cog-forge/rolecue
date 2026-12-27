// The skills to practice most are one line of the note, so the person can read and edit what the AI gets. Both languages
// are read, because the note can have been written in the other one.
const FOCUS_LINE = /^[ \t]*(?:Focus on|Tập trung vào):[ \t]*(.*)$/imu;

export function focusedSkills(note: string): string[] {
  const line = FOCUS_LINE.exec(note)?.[1] ?? "";
  return line
    .split(",")
    .map((skill) => skill.trim().replace(/\.$/, ""))
    .filter(Boolean);
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Puts a skill in the focus line of the note, or takes it out. The rest of the note stays as it is. */
export function toggleFocus(note: string, skill: string, prefix: string) {
  const current = focusedSkills(note);
  const next = current.some((item) => same(item, skill))
    ? current.filter((item) => !same(item, skill))
    : [...current, skill];
  const line = next.length ? `${prefix} ${next.join(", ")}` : "";
  // A function, so "$" in a skill's name is not read as a replacement pattern.
  if (FOCUS_LINE.test(note))
    return note.replace(FOCUS_LINE, () => line).replace(/^\n+|\n+$/g, "");
  return [line, note.trim()].filter(Boolean).join("\n");
}

export function isFocused(note: string, skill: string) {
  return focusedSkills(note).some((item) => same(item, skill));
}
