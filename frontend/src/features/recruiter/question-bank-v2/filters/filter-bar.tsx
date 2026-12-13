"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ChevronDown, Pin, PinOff, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { cn } from "@/lib/utils";
import { getFieldOptions, qbankKeys } from "../api/qbank2";
import type { FacetOption, FieldDescriptor, FilterNode } from "../api/types";
import { dotClass, dotStyle, isHexColor } from "../utils/colors";
import {
  clausesOf,
  getClause,
  removeClause,
  setClause,
  type Clause,
} from "./ast";

type Props = {
  fields: FieldDescriptor[];
  filter: FilterNode;
  onChange: (next: FilterNode) => void;
  onTogglePin: (key: string, pinned: boolean) => void;
};

const LIST_TYPES = new Set([
  "enum",
  "ref",
  "multi_ref",
  "select",
  "multi_select",
]);

export function FilterBar({ fields, filter, onChange, onTogglePin }: Props) {
  const t = useTranslations("qbank.filters");
  const active = new Set(clausesOf(filter).map((c) => c.field));
  // A field shows on the bar when it is pinned or currently filtering.
  const visible = fields.filter((f) => f.pinned || active.has(f.key));
  const hidden = fields.filter((f) => !visible.includes(f));

  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label={t("barLabel")}
    >
      {visible.map((f) => (
        <FieldPill
          key={f.key}
          field={f}
          filter={filter}
          onChange={onChange}
          onTogglePin={onTogglePin}
        />
      ))}
      {hidden.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="h-8 gap-1">
              <Plus className="size-4" aria-hidden />
              {t("addField")}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-56 p-0">
            <Command>
              <CommandInput placeholder={t("searchFields")} />
              <CommandList>
                <CommandEmpty>{t("noFields")}</CommandEmpty>
                <CommandGroup>
                  {hidden.map((f) => (
                    <CommandItem
                      key={f.key}
                      value={f.name}
                      onSelect={() => onTogglePin(f.key, true)}
                    >
                      {f.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
      {active.size > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="h-8"
          onClick={() => onChange({})}
        >
          {t("clearAll")}
        </Button>
      )}
    </div>
  );
}

function FieldPill({
  field,
  filter,
  onChange,
  onTogglePin,
}: {
  field: FieldDescriptor;
  filter: FilterNode;
  onChange: (n: FilterNode) => void;
  onTogglePin: (key: string, pinned: boolean) => void;
}) {
  const t = useTranslations("qbank.filters");
  const user = useSessionUser();
  const [open, setOpen] = useState(false);
  const clause = getClause(filter, field.key);
  const isList = LIST_TYPES.has(field.type);

  // Names of selected values: needed even when the popover is closed, so the pill reads "Labels: go, perf".
  const names = useQuery({
    queryKey: qbankKeys.options(user.id, field.key, filter, ""),
    queryFn: ({ signal }) => getFieldOptions(field.key, filter, "", signal),
    enabled:
      isList &&
      (open || (clause?.values.length ?? 0) > 0) &&
      field.key !== "status",
    staleTime: 15_000,
  });

  const nameOf = (v: string) =>
    field.options?.find((o) => o.id === v)?.label ??
    names.data?.find((o) => o.id === v)?.label ??
    v;

  let summary = field.name;
  if (clause) {
    if (clause.op === "empty") summary = `${field.name}: ${t("ops.empty")}`;
    else if (clause.op === "not_empty")
      summary = `${field.name}: ${t("ops.notEmpty")}`;
    else if (clause.op === "within_last")
      summary = `${field.name}: ${t("withinLast", { n: clause.values[0] ?? "" })}`;
    else {
      const shown = clause.values.slice(0, 2).map(nameOf).join(", ");
      const extra =
        clause.values.length > 2 ? ` +${clause.values.length - 2}` : "";
      const prefix = clause.op === "not_in" ? `${t("not")} ` : "";
      summary = `${field.name}: ${prefix}${shown}${extra}`;
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant={clause ? "secondary" : "outline"}
          size="sm"
          className={cn("h-8 max-w-64 gap-1", clause && "border-primary/40")}
        >
          <span className="truncate">{summary}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-60" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-medium">{field.name}</span>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={field.pinned ? t("unpin") : t("pin")}
              onClick={() => onTogglePin(field.key, !field.pinned)}
            >
              {field.pinned ? (
                <PinOff className="size-4" />
              ) : (
                <Pin className="size-4" />
              )}
            </Button>
            {clause && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("clear")}
                onClick={() => onChange(removeClause(filter, field.key))}
              >
                <X className="size-4" />
              </Button>
            )}
          </div>
        </div>
        {isList ? (
          <ListEditor
            field={field}
            filter={filter}
            clause={clause}
            onChange={onChange}
          />
        ) : field.type === "date" ? (
          <DateEditor
            field={field}
            filter={filter}
            clause={clause}
            onChange={onChange}
          />
        ) : field.type === "number" ? (
          <NumberEditor
            field={field}
            filter={filter}
            clause={clause}
            onChange={onChange}
          />
        ) : field.type === "boolean" ? (
          <BooleanEditor
            field={field}
            filter={filter}
            clause={clause}
            onChange={onChange}
          />
        ) : (
          <TextEditor
            field={field}
            filter={filter}
            clause={clause}
            onChange={onChange}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

export type EditorProps = {
  field: FieldDescriptor;
  filter: FilterNode;
  clause?: Clause;
  onChange: (n: FilterNode) => void;
};

function ListEditor({ field, filter, clause, onChange }: EditorProps) {
  const t = useTranslations("qbank.filters");
  const user = useSessionUser();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setDebounced(search.trim()), 200);
    return () => clearTimeout(id);
  }, [search]);

  const options = useQuery({
    queryKey: qbankKeys.options(user.id, field.key, filter, debounced),
    queryFn: ({ signal }) =>
      getFieldOptions(field.key, filter, debounced, signal),
    placeholderData: (prev) => prev,
  });
  const selected = new Set(clause?.values ?? []);
  const op =
    clause?.op && clause.op !== "empty" && clause.op !== "not_empty"
      ? clause.op
      : "in";
  const canAll = field.operators.includes("all");
  const canNot = field.operators.includes("not_in");

  const apply = (values: string[], nextOp = op) =>
    onChange(setClause(filter, { field: field.key, op: nextOp, values }));

  const toggle = (o: FacetOption) => {
    const next = new Set(selected);
    if (next.has(o.id)) next.delete(o.id);
    else next.add(o.id);
    apply([...next]);
  };

  // Counts change after every click; the order must not, or the list jumps under the pointer.
  // A tree (topics) keeps the order the server gives, which is the order of its branches.
  const isTree = field.key === "topic";
  const list = isTree
    ? [...(options.data ?? [])]
    : [...(options.data ?? [])].sort((a, b) => a.label.localeCompare(b.label));
  const total = list.length;
  const chosen = list.filter((o) => selected.has(o.id)).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t("search")}
        aria-label={t("search")}
        className="h-8"
      />
      {(canAll || canNot) && (
        <div className="flex gap-1" role="radiogroup" aria-label={t("match")}>
          {[
            ["in", t("matchAny")],
            ...(canAll ? [["all", t("matchAll")]] : []),
            ...(canNot ? [["not_in", t("matchNone")]] : []),
          ].map(([value, label]) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={op === value ? "default" : "ghost"}
              className={cn(
                "h-7 flex-1 text-xs",
                op === value &&
                  "bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90",
              )}
              aria-pressed={op === value}
              onClick={() => apply([...selected], value)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      <ul
        className="max-h-[min(24rem,55dvh)] min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain pr-1"
        aria-busy={options.isFetching}
      >
        {list.map((o) => (
          <li key={o.id}>
            <label
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted",
                selected.has(o.id) && "bg-brand-primary/10 font-medium",
              )}
            >
              {isTree && (o.depth ?? 1) > 1 && (
                <span
                  className="flex shrink-0 items-center text-muted-foreground/70 select-none"
                  style={{ paddingLeft: `${((o.depth ?? 1) - 2) * 14}px` }}
                  aria-hidden
                >
                  <span className="mb-1.5 inline-block h-3 w-3 rounded-bl-md border-b border-l border-current" />
                </span>
              )}
              <Checkbox
                checked={selected.has(o.id)}
                onCheckedChange={() => toggle(o)}
              />
              {(o.color || SEMANTIC_DOT[o.id]) && (
                <span
                  className={cn(
                    "size-2.5 rounded-full",
                    o.color && !isHexColor(o.color)
                      ? dotClass(o.color)
                      : SEMANTIC_DOT[o.id],
                  )}
                  style={dotStyle(o.color)}
                  aria-hidden
                />
              )}
              <span className="flex-1 truncate">{o.label}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {o.count}
              </span>
            </label>
          </li>
        ))}
        {!options.isLoading && list.length === 0 && (
          <li className="px-2 py-3 text-sm text-muted-foreground">
            {t("noOptions")}
          </li>
        )}
      </ul>
      <div className="flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
        <span>{t("ofCount", { n: chosen, m: total })}</span>
        <div className="flex gap-1">
          {field.operators.includes("empty") && (
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={() =>
                onChange(
                  setClause(filter, {
                    field: field.key,
                    op: "empty",
                    values: [],
                  }),
                )
              }
            >
              {t("ops.empty")}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="h-6 px-2 text-xs"
            onClick={() => onChange(removeClause(filter, field.key))}
          >
            {t("clear")}
          </Button>
        </div>
      </div>
    </div>
  );
}

const SEMANTIC_DOT: Record<string, string> = {
  draft: "bg-amber-500",
  ready: "bg-emerald-500",
  archived: "bg-slate-400",
  easy: "bg-emerald-500",
  medium: "bg-amber-500",
  hard: "bg-rose-500",
};

const WITHIN = ["7d", "30d", "90d", "6m", "1y"];

function DateEditor({ field, filter, clause, onChange }: EditorProps) {
  const t = useTranslations("qbank.filters");
  const [from, setFrom] = useState(
    clause?.op === "between" ? (clause.values[0] ?? "") : "",
  );
  const [to, setTo] = useState(
    clause?.op === "between" ? (clause.values[1] ?? "") : "",
  );
  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap gap-1.5">
        {WITHIN.map((w) => (
          <Button
            key={w}
            size="sm"
            variant={
              clause?.op === "within_last" && clause.values[0] === w
                ? "secondary"
                : "outline"
            }
            className="h-7 text-xs"
            onClick={() =>
              onChange(
                setClause(filter, {
                  field: field.key,
                  op: "within_last",
                  values: [w],
                }),
              )
            }
          >
            {t("withinLast", { n: w })}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          aria-label={t("from")}
          className="h-8"
        />
        <Input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          aria-label={t("to")}
          className="h-8"
        />
      </div>
      <Button
        size="sm"
        className="w-full"
        disabled={!from || !to}
        onClick={() =>
          onChange(
            setClause(filter, {
              field: field.key,
              op: "between",
              values: [from, to],
            }),
          )
        }
      >
        {t("apply")}
      </Button>
    </div>
  );
}

function NumberEditor({ field, filter, clause, onChange }: EditorProps) {
  const t = useTranslations("qbank.filters");
  const [op, setOp] = useState(clause?.op ?? "gte");
  const [value, setValue] = useState(clause?.values[0] ?? "");
  return (
    <div className="space-y-2 p-3">
      <div className="flex gap-2">
        <select
          aria-label={t("operator")}
          value={op}
          onChange={(e) => setOp(e.target.value)}
          className="h-8 rounded-md border bg-background px-2 text-sm"
        >
          {["eq", "gt", "gte", "lt", "lte"]
            .filter((o) => field.operators.includes(o))
            .map((o) => (
              <option key={o} value={o}>
                {t(`numberOps.${o}` as "numberOps.eq")}
              </option>
            ))}
        </select>
        <Input
          type="number"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-8"
        />
      </div>
      <Button
        size="sm"
        className="w-full"
        disabled={value === ""}
        onClick={() =>
          onChange(setClause(filter, { field: field.key, op, values: [value] }))
        }
      >
        {t("apply")}
      </Button>
    </div>
  );
}

function BooleanEditor({ field, filter, clause, onChange }: EditorProps) {
  const t = useTranslations("qbank.filters");
  return (
    <div className="flex gap-2 p-3">
      {(["true", "false"] as const).map((v) => (
        <Button
          key={v}
          size="sm"
          variant={clause?.values[0] === v ? "secondary" : "outline"}
          onClick={() =>
            onChange(
              setClause(filter, { field: field.key, op: "eq", values: [v] }),
            )
          }
        >
          {t(v === "true" ? "yes" : "no")}
        </Button>
      ))}
    </div>
  );
}

function TextEditor({ field, filter, clause, onChange }: EditorProps) {
  const t = useTranslations("qbank.filters");
  const [value, setValue] = useState(clause?.values[0] ?? "");
  return (
    <div className="space-y-2 p-3">
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t("contains")}
        className="h-8"
        maxLength={200}
      />
      <Button
        size="sm"
        className="w-full"
        disabled={!value.trim()}
        onClick={() =>
          onChange(
            setClause(filter, {
              field: field.key,
              op: "contains",
              values: [value.trim()],
            }),
          )
        }
      >
        {t("apply")}
      </Button>
    </div>
  );
}

/** The right-hand pane of the filter panel: the editor that fits the field type. */
export function FieldEditor(props: EditorProps) {
  const { field } = props;
  if (LIST_TYPES.has(field.type)) return <ListEditor {...props} />;
  if (field.type === "date") return <DateEditor {...props} />;
  if (field.type === "number") return <NumberEditor {...props} />;
  if (field.type === "boolean") return <BooleanEditor {...props} />;
  return <TextEditor {...props} />;
}
