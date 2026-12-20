// The columns of the question list. The account's choice lives in its preferences (view.columns).
export type ColumnKey =
  | "key"
  | "summary"
  | "labels"
  | "difficulty"
  | "level"
  | "type"
  | "used"
  | "updated";

export const OPTIONAL_COLUMNS: ColumnKey[] = [
  "key",
  "labels",
  "difficulty",
  "level",
  "type",
  "used",
  "updated",
];
export const DEFAULT_COLUMNS: ColumnKey[] = ["difficulty", "updated"];

export const sameColumns = (a: string[], b: string[]) =>
  a.length === b.length && a.every((c) => b.includes(c));

/** The saved columns the list can show, in list order. Unknown keys (a column added later) are ignored. */
export function listColumns(saved: string[]): ColumnKey[] {
  return OPTIONAL_COLUMNS.filter((c) => saved.includes(c));
}
