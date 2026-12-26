import { useTranslations } from "next-intl";
import { useSeniorityLevel } from "@/lib/i18n/seniority-level";
import { useDifficulty } from "./use-difficulty";

type CodedItem = {
  code: string;
  title: string;
  detail: string;
  params?: Record<string, string | number>;
};

/**
 * Writes a check or suggestion of the server in the reader's language, from its code and values. One this page
 * does not know, or that needs values the server did not send, is shown as the server wrote it.
 */
export function useCodedText(group: "preflight.checks" | "goal.suggestions") {
  const t = useTranslations("recruiter.insights");
  const seniorityLevel = useSeniorityLevel();
  const difficulty = useDifficulty();
  return ({ code, title, detail, params }: CodedItem) => {
    // The codes come from the server, so the keys are only known at run time.
    const [titleKey, detailKey] = ["title", "detail"].map(
      (part) => `${group}.${code}.${part}` as Parameters<typeof t>[0],
    );
    if (
      !t.has(titleKey) ||
      (!params && `${t.raw(titleKey)}${t.raw(detailKey)}`.includes("{"))
    )
      return { title, detail };
    const values = { ...params };
    if (values.level) values.level = seniorityLevel(String(values.level));
    if (values.difficulty)
      values.difficulty = difficulty(String(values.difficulty));
    return { title: t(titleKey, values), detail: t(detailKey, values) };
  };
}
