// The text of a question with case, spacing and punctuation removed, so "Explain closures." and
// "explain  closures" count as the same question when a duplicate is checked.
export function normalizeQuestionText(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// A duplicate must say something different from the question it was copied from.
export function sameQuestionText(a: string, b: string) {
  const left = normalizeQuestionText(a);
  return left !== "" && left === normalizeQuestionText(b);
}
