"use client";

import { useTranslations } from "next-intl";
import { Trash2, X } from "lucide-react";
import type { FieldDescriptor, FilterNode } from "../api/types";
import { clausesOf, removeClause } from "./ast";
import { useValueNames } from "./use-value-names";

// The filters in effect, always visible: one chip per active field (name in bold, then its values), a clear
// "x" on each chip, and a highlighted "Clear all". Shared by the list page and the import popup.
export function ActiveFilterBar({
  fields,
  filter,
  onChange,
  matching,
}: {
  fields: FieldDescriptor[];
  filter: FilterNode;
  onChange: (f: FilterNode) => void;
  matching?: number;
}) {
  const t = useTranslations("qbank.filters");
  const clauses = clausesOf(filter);
  const nameOf = useValueNames(
    fields,
    clauses.map((c) => c.field),
  );
  if (clauses.length === 0) return null;
  return (
    <div
      className="flex basis-full flex-wrap items-center gap-2.5 rounded-xl border border-violet-500/30 bg-violet-500/5 px-3.5 py-3"
      aria-live="polite"
    >
      {matching !== undefined && (
        <span className="rounded-full bg-violet-600 px-2.5 py-1 text-xs font-semibold text-white tabular-nums">
          {t("matching", { count: matching })}
        </span>
      )}
      {clauses.map((c) => {
        const fname = fields.find((f) => f.key === c.field)?.name ?? c.field;
        const shown = c.values
          .slice(0, 2)
          .map((v) => nameOf(c.field, v))
          .join(", ");
        const extra = c.values.length > 2 ? c.values.length - 2 : 0;
        return (
          <span
            key={c.field}
            className="inline-flex max-w-full items-center gap-2 rounded-full border border-violet-500/40 bg-background py-1 pr-1.5 pl-3 text-sm shadow-sm"
          >
            <span className="font-semibold text-violet-700 dark:text-violet-300">
              {fname}
            </span>
            {shown && <span className="truncate text-foreground">{shown}</span>}
            {extra > 0 && (
              <span className="rounded-full bg-violet-500/15 px-1.5 text-xs font-semibold text-violet-700 tabular-nums dark:text-violet-300">
                +{extra}
              </span>
            )}
            <button
              type="button"
              aria-label={t("removeFilter", { name: fname })}
              title={t("removeFilter", { name: fname })}
              onClick={() => onChange(removeClause(filter, c.field))}
              className="cursor-pointer rounded-full bg-rose-500/15 p-1 text-rose-600 transition-colors hover:bg-rose-600 hover:text-white focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-rose-300"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        );
      })}
      <button
        type="button"
        onClick={() => onChange({})}
        className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/10 px-3.5 py-1.5 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-600 hover:text-white focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-rose-300"
      >
        <Trash2 className="size-4" aria-hidden />
        {t("clearAll")}
      </button>
    </div>
  );
}
