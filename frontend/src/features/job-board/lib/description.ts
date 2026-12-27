export type DescriptionBlock =
  | { kind: "heading"; text: string }
  | { kind: "text"; text: string }
  | { kind: "list"; items: string[] };

const BULLET = /^\s*(?:[-–—*•·●▪◦]|\d{1,2}[.)])\s+/u;
const HEADING_MAX = 60;

/**
 * Gives a job description pasted as plain text its shape back: lines that start with a mark are a list, and a short line that
 * stands over a list or ends with a colon is a heading. Nothing is added, and the words stay as the recruiter wrote them.
 */
export function describeJob(text: string): DescriptionBlock[] {
  const lines = text.split(/\r?\n/);
  const blocks: DescriptionBlock[] = [];
  const nextFilled = (from: number) =>
    lines.slice(from + 1).find((line) => line.trim()) ?? "";
  let gap = true;
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) {
      gap = true;
      return;
    }
    const last = blocks.at(-1);
    if (BULLET.test(line)) {
      const item = line.replace(BULLET, "").trim();
      if (last?.kind === "list") last.items.push(item);
      else blocks.push({ kind: "list", items: [item] });
    } else if (last?.kind === "list" && !gap && /^\s/.test(line)) {
      // An indented line goes on with the item above it.
      last.items[last.items.length - 1] += ` ${trimmed}`;
    } else if (
      trimmed.length <= HEADING_MAX &&
      !/[.!?;,]$/.test(trimmed) &&
      (trimmed.endsWith(":") ||
        BULLET.test(nextFilled(index)) ||
        (gap && index > 0 && lines[index + 1]?.trim()))
    ) {
      blocks.push({ kind: "heading", text: trimmed.replace(/:$/, "") });
    } else if (last?.kind === "text" && !gap) last.text += `\n${trimmed}`;
    else blocks.push({ kind: "text", text: trimmed });
    gap = false;
  });
  return blocks;
}
