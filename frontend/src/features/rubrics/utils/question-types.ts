// The question types the system's own rubrics use. They are suggestions, not a fixed list: the database only
// requires a lower-case slug, so a Recruiter can name a type of their own.
export const starterQuestionTypes = [
  "concept_explanation",
  "comparison_choice",
  "scenario_debugging",
  "technical_experience",
] as const;
export type StarterQuestionType = (typeof starterQuestionTypes)[number];

export function isStarterQuestionType(
  value: string,
): value is StarterQuestionType {
  return (starterQuestionTypes as readonly string[]).includes(value);
}

// Turns what a person types into the slug the API accepts: lower-case letters, digits and underscores,
// starting with a letter, at most 64 characters. Accents are dropped ("Kiến thức" -> "kien_thuc").
export function slugifyQuestionType(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, 64)
    .replace(/_+$/, "");
}

// A slug as words, for a type that has no translated name: "api_design" -> "Api design".
export function humanizeQuestionType(slug: string): string {
  const words = slug.replace(/_+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : words;
}
