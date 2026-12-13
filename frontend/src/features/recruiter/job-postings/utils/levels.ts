import { levels } from "../schemas/job-posting-schema";
import type { BankOption } from "@/features/recruiter/question-bank-v2/api/types";

type Translator = {
  (key: string): string;
  has: (key: string) => boolean;
};

/** A built-in level follows the interface language; a level the recruiter added shows the name they typed. */
export function levelLabel(tp: unknown, level: string): string {
  const t = tp as Translator;
  const key = `level.${level}`;
  return t.has(key) ? t(key) : level;
}

export type LevelChoice = { value: string; label: string };

/**
 * The levels a posting may use for this account: the built-in ones and the ones the recruiter added, in the order
 * they arranged them. A level the recruiter hid is left out unless the posting already uses it. While the lists
 * load, only the built-in levels are offered.
 */
export function levelChoices(
  options: BankOption[],
  nameOf: (o: BankOption) => string,
  tp: unknown,
  current?: string,
): LevelChoice[] {
  const valueOf = (o: BankOption) =>
    o.system ? o.default_name.toLowerCase() : o.name;
  const ordered = [...options].sort((a, b) => a.position - b.position);
  const out: LevelChoice[] = [];
  for (const o of ordered) {
    const value = valueOf(o);
    if (o.hidden && value !== current) continue;
    // Built-in levels always have a value the server knows; skip any other system row.
    if (o.system && !(levels as readonly string[]).includes(value)) continue;
    out.push({ value, label: nameOf(o) });
  }
  if (out.length === 0) {
    return levels.map((l) => ({ value: l, label: levelLabel(tp, l) }));
  }
  if (current && !out.some((c) => c.value === current)) {
    out.push({ value: current, label: levelLabel(tp, current) });
  }
  return out;
}
