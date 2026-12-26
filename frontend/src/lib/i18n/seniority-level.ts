import { useTranslations } from "next-intl";

const LEVELS = ["intern", "junior", "mid", "senior", "lead"] as const;

/** Turns a stored seniority level into the reader's words; an unknown value is shown as received. */
export function useSeniorityLevel() {
  const t = useTranslations("common.seniorityLevels");
  return (raw: string) => {
    const level = LEVELS.find((known) => known === raw.trim().toLowerCase());
    return level ? t(level) : raw;
  };
}
