import type { FilterNode, SortSpec } from "../api/types";

// The Basic panel edits a flat AND of one clause per field. Anything richer (OR, NOT, nesting) is
// "advanced": it is kept intact, shown in Advanced, and never silently flattened.

export const EMPTY_FILTER: FilterNode = {};

export type Clause = { field: string; op: string; values: string[] };

export function isEmptyFilter(f: FilterNode): boolean {
  return !f.and?.length && !f.or?.length && !f.not && !f.field;
}

export function isBasic(f: FilterNode): boolean {
  if (isEmptyFilter(f)) return true;
  if (f.field) return true;
  if (f.and) return f.and.every((c) => !!c.field && !c.and && !c.or && !c.not);
  return false;
}

export function clausesOf(f: FilterNode): Clause[] {
  if (isEmptyFilter(f) || !isBasic(f)) return [];
  const nodes = f.field ? [f] : (f.and ?? []);
  return nodes.map((n) => ({
    field: n.field as string,
    op: n.op as string,
    values: n.values ?? [],
  }));
}

export function fromClauses(clauses: Clause[]): FilterNode {
  const list = clauses.map((c) => ({
    field: c.field,
    op: c.op,
    ...(c.values.length ? { values: c.values } : {}),
  }));
  if (list.length === 0) return {};
  if (list.length === 1) return { and: list };
  return { and: list };
}

export function getClause(f: FilterNode, field: string): Clause | undefined {
  return clausesOf(f).find((c) => c.field === field);
}

const VALUELESS = new Set(["empty", "not_empty"]);

/** Drops the rules that have no value yet: applying one would match nothing and look like an empty bank. */
export function dropEmptyRules(f: FilterNode): FilterNode {
  if (f.field)
    return VALUELESS.has(f.op ?? "") || f.values?.length ? f : {};
  if (f.not) {
    const inner = dropEmptyRules(f.not);
    return isEmptyFilter(inner) ? {} : { not: inner };
  }
  const key = f.or ? "or" : "and";
  const kids = (f[key] ?? [])
    .map(dropEmptyRules)
    .filter((k) => !isEmptyFilter(k));
  return kids.length ? { [key]: kids } : {};
}

/** Sets (or, when values are empty for a value operator, removes) the clause of a field. */
export function setClause(f: FilterNode, clause: Clause): FilterNode {
  const rest = clausesOf(f).filter((c) => c.field !== clause.field);
  if (!VALUELESS.has(clause.op) && clause.values.length === 0)
    return fromClauses(rest);
  return fromClauses([...rest, clause]);
}

export function removeClause(f: FilterNode, field: string): FilterNode {
  return fromClauses(clausesOf(f).filter((c) => c.field !== field));
}

export function countClauses(f: FilterNode): number {
  if (isEmptyFilter(f)) return 0;
  if (f.field) return 1;
  const kids = f.and ?? f.or ?? (f.not ? [f.not] : []);
  return kids.reduce((n, k) => n + countClauses(k), 0);
}

// ---- URL state: ?f=<base64url AST>&q=<text>&sort=<field:dir> ----

export function encodeAst(f: FilterNode): string {
  if (isEmptyFilter(f)) return "";
  const bytes = new TextEncoder().encode(JSON.stringify(f));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeAst(raw: string | null | undefined): FilterNode {
  if (!raw) return {};
  try {
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return sanitize(parsed);
  } catch {
    return {};
  }
}

function sanitize(n: unknown, depth = 0): FilterNode {
  if (!n || typeof n !== "object" || depth > 4) return {};
  const o = n as Record<string, unknown>;
  const out: FilterNode = {};
  if (Array.isArray(o.and)) out.and = o.and.map((c) => sanitize(c, depth + 1));
  if (Array.isArray(o.or)) out.or = o.or.map((c) => sanitize(c, depth + 1));
  if (o.not) out.not = sanitize(o.not, depth + 1);
  if (typeof o.field === "string") out.field = o.field;
  if (typeof o.op === "string") out.op = o.op;
  if (Array.isArray(o.values))
    out.values = o.values.filter((v): v is string => typeof v === "string");
  return out;
}

export function encodeSort(s: SortSpec | undefined): string {
  return s ? `${s.field}:${s.dir}` : "";
}
export function decodeSort(
  raw: string | null | undefined,
): SortSpec | undefined {
  if (!raw) return undefined;
  const [field, dir] = raw.split(":");
  if (!field || (dir !== "asc" && dir !== "desc")) return undefined;
  return { field, dir };
}

/**
 * The fields a filter picker may offer: the ones the account did not hide, plus any hidden field that an active rule
 * still uses, so a rule is never stranded without its field.
 */
export function selectableFields<T extends { key: string; hidden?: boolean }>(
  fields: T[],
  filter: FilterNode,
): T[] {
  const used = new Set(clausesOf(filter).map((c) => c.field));
  return fields.filter((f) => !f.hidden || used.has(f.key));
}
