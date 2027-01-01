"use client";

import { useTranslations } from "next-intl";

// The four system scoring guides are stored in English; their names and descriptions follow the interface
// language. A guide someone made keeps what they typed.
const SYSTEM = {
  "Explain a mechanism and justify a solution": "mechanism",
  "Compare options and choose": "comparison",
  "Diagnose and resolve a scenario": "scenario",
  "Describe hands-on technical experience": "experience",
} as const;

export function useGuideText() {
  const t = useTranslations("admin.systemGuides");
  const keyOf = (name: string) =>
    SYSTEM[name as keyof typeof SYSTEM] as
      (typeof SYSTEM)[keyof typeof SYSTEM] | undefined;
  return {
    name: (name: string) => {
      const key = keyOf(name);
      return key ? t(`${key}.name`) : name;
    },
    description: (name: string, stored: string) => {
      const key = keyOf(name);
      return key ? t(`${key}.description`) : stored;
    },
  };
}
