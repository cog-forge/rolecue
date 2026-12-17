import { useTranslations } from "next-intl";

// Stored values come in several spellings ("full_time", "Full-time"), so the key ignores case and separators.
const KEYS = {
  fulltime: "fullTime",
  parttime: "partTime",
  contract: "contract",
  internship: "internship",
  freelance: "freelance",
} as const;

export function employmentTypeKey(raw: string) {
  const normalized = raw.toLowerCase().replace(/[^a-z]/g, "");
  return KEYS[normalized as keyof typeof KEYS] ?? null;
}

/** Turns a stored employment type into the reader's words; an unknown value is only tidied up. */
export function useEmploymentType() {
  const t = useTranslations("common.employmentTypes");
  return (raw: string) => {
    const key = employmentTypeKey(raw);
    if (key) return t(key);
    const words = raw.replace(/[_-]+/g, " ").trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
  };
}
