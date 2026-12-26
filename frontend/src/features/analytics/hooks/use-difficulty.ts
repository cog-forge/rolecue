import { useTranslations } from "next-intl";

const LEVELS = ["easy", "medium", "hard"] as const;

/** Turns a question's difficulty into the reader's words; an unknown value is shown as received. */
export function useDifficulty() {
  const t = useTranslations("recruiter.insights.difficulty");
  return (raw: string) => {
    const level = LEVELS.find((known) => known === raw.trim().toLowerCase());
    return level ? t(level) : raw;
  };
}
