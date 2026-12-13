import type {
  BankOption,
  BankPrefs,
  OptionKind,
  OptionSets,
  RequirableField,
} from "../api/types";

export const EMPTY_SETS: OptionSets = {
  status: [],
  difficulty: [],
  question_type: [],
  seniority: [],
  archive_reason: [],
};

/** The values a picker may offer: hidden ones are left out unless a question still holds one (`keep`). */
export function pickable(
  list: BankOption[],
  keep: (string | null | undefined)[] = [],
): BankOption[] {
  const kept = new Set(keep.filter((k): k is string => !!k));
  return list.filter((o) => !o.hidden || kept.has(o.key));
}

export const findOption = (
  list: BankOption[],
  key: string | null | undefined,
) => (key ? list.find((o) => o.key === key) : undefined);

/** The key that selects a built-in value's translation. Levels are keyed by id, so they use their default name. */
export function systemTextKey(o: BankOption): string {
  return o.kind === "seniority" ? o.default_name.toLowerCase() : o.key;
}

/**
 * The name to show. A built-in value the account did not rename follows the interface language; a renamed
 * built-in or a custom value shows the name the account typed.
 */
export function optionName(
  o: BankOption | undefined,
  fallbackKey: string,
  translate?: (kind: OptionKind, textKey: string) => string | undefined,
): string {
  if (!o) return humanizeKey(fallbackKey);
  if (o.system && o.name === o.default_name && translate) {
    return translate(o.kind, systemTextKey(o)) ?? o.name;
  }
  return o.name;
}

/** A readable form of a stored key that no list knows (a value deleted elsewhere). */
export function humanizeKey(key: string): string {
  const spaced = key.replace(/_/g, " ").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : key;
}

/** Moves one key and returns the new order (the list is not changed). */
export function moveKey(keys: string[], from: number, to: number): string[] {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= keys.length ||
    to >= keys.length
  )
    return keys;
  const next = keys.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export const customCount = (list: BankOption[]) =>
  list.filter((o) => !o.system).length;

/** Fields the account made mandatory that a new question does not have yet. */
export function missingRequired(
  required: RequirableField[],
  draft: {
    difficulty?: string | null;
    question_type?: string | null;
    level_id?: string | null;
    topic_id?: string | null;
    labels?: string[];
  },
): RequirableField[] {
  return required.filter((field) => {
    switch (field) {
      case "difficulty":
        return !draft.difficulty;
      case "question_type":
        return !draft.question_type;
      case "level":
        return !draft.level_id;
      case "topic":
        return !draft.topic_id;
      case "labels":
        return !(draft.labels && draft.labels.length > 0);
    }
  });
}

export const DEFAULT_PREFS: BankPrefs = {
  defaults: {
    difficulty: null,
    question_type: null,
    level_id: null,
    topic_id: null,
    label_ids: [],
    answer_time_seconds: null,
  },
  required: [],
  view: {
    page_size: 25,
    sort_field: "updated",
    sort_dir: "desc",
    columns: ["status", "difficulty", "updated"],
  },
  filter_fields: { hidden: [], order: [] },
};

/** Adds or removes a value from a list, keeping order and never duplicating. */
export function toggleIn<T>(list: T[], value: T, on: boolean): T[] {
  const without = list.filter((v) => v !== value);
  return on ? [...without, value] : without;
}
