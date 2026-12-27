import type { RoleRequirement } from "../schemas/role-profile-schema";

/** A piece of the job description and the requirements (by index) it proves or names. */
export type MarkedText = Readonly<{
  text: string;
  /** The sentences a requirement was read from. */
  evidence: readonly number[];
  /** The words of the requirement itself. */
  names: readonly number[];
}>;

type Range = { start: number; end: number; index: number; name: boolean };

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The API checks a quote after cleaning up white space, so the same words can be broken over lines in the text here.
function quotePattern(quote: string) {
  const words = quote.trim().split(/\s+/).filter(Boolean);
  return words.length ? new RegExp(words.map(escape).join("\\s+"), "iu") : null;
}

// Whole words only: "Java" is not in "JavaScript", and "C" is not in "C#" or "C++".
function namePattern(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${words.map(escape).join("\\s+")}(?![\\p{L}\\p{N}+#])`,
    "giu",
  );
}

/** Cuts the job description where a requirement's quote or name starts or ends. The pieces put together are the text. */
export function markEvidence(
  text: string,
  requirements: readonly Pick<RoleRequirement, "name" | "evidenceText">[],
): MarkedText[] {
  const ranges: Range[] = [];
  requirements.forEach(({ name, evidenceText }, index) => {
    const quote = evidenceText && quotePattern(evidenceText)?.exec(text);
    if (quote)
      ranges.push({
        start: quote.index,
        end: quote.index + quote[0].length,
        index,
        name: false,
      });
    const words = namePattern(name);
    if (words)
      for (const match of text.matchAll(words))
        ranges.push({
          start: match.index,
          end: match.index + match[0].length,
          index,
          name: true,
        });
  });
  const cuts = [
    ...new Set([0, text.length, ...ranges.flatMap((r) => [r.start, r.end])]),
  ].sort((a, b) => a - b);
  return cuts.slice(0, -1).map((start, position) => {
    const end = cuts[position + 1];
    const over = ranges.filter((r) => r.start <= start && r.end >= end);
    const indexes = (name: boolean) => [
      ...new Set(over.filter((r) => r.name === name).map((r) => r.index)),
    ];
    return {
      text: text.slice(start, end),
      evidence: indexes(false),
      names: indexes(true),
    };
  });
}
