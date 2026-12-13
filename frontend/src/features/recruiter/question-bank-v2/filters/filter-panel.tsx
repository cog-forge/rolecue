"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Filter, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { FieldDescriptor, FilterNode } from "../api/types";
import { clausesOf, countClauses, isBasic, removeClause } from "./ast";
import { FieldEditor } from "./filter-bar";
import { RqlEditor } from "./rql-editor";
import { useValueNames } from "./use-value-names";

type Mode = "basic" | "advanced" | "rql";

const TAB_ON =
  "cursor-pointer data-[state=active]:bg-brand-primary data-[state=active]:text-white data-[state=active]:shadow-sm";

type Props = {
  fields: FieldDescriptor[];
  filter: FilterNode;
  onChange: (next: FilterNode) => void;
  onTogglePin: (key: string, pinned: boolean) => void;
  rql?: string;
  onRqlChange?: (v: string) => void;
  /** Runs the RQL text; resolves false when it has an error (the panel then stays open). */
  onRqlRun?: () => Promise<boolean> | void;
  onOpenRql?: () => void;
  rqlError?: string | null;
  rqlRunning?: boolean;
  /** Pickers hide the RQL tab. */
  hideRql?: boolean;
  /** "dialog" opens a centred popup that applies only on Apply; "popover" (default) applies as you click. */
  variant?: "popover" | "dialog";
};

// One Filter button that opens a Jira-style panel: Basic (field list + values), Advanced (rules joined by
// AND / OR) and RQL (text query). Saved filters sit at the top right. Fields can be pinned to the list.
export function FilterPanel(props: Props) {
  const t = useTranslations("qbank.filters");
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("basic");

  // The panel edits a draft and applies it shortly after the last click, so ten clicks do not mean ten searches
  // and the list behind the panel does not flicker. "Apply" applies at once.
  const [draft, setDraft] = useState<FilterNode>(props.filter);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(props.onChange);
  useEffect(() => {
    latest.current = props.onChange;
  });
  // A filter changed outside the panel (URL, saved filter) replaces the draft, reset during render.
  const external = JSON.stringify(props.filter);
  const [syncedExternal, setSyncedExternal] = useState(external);
  if (syncedExternal !== external) {
    setSyncedExternal(external);
    setDraft(props.filter);
  }
  const isDialog = props.variant === "dialog";
  const paneClass = isDialog ? "min-h-0 flex-1" : "h-[22rem] min-h-0 shrink";
  const setFilterDraft = (next: FilterNode) => {
    setDraft(next);
    if (isDialog) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current(next), 350);
  };
  const flush = (next: FilterNode = draft) => {
    if (timer.current) clearTimeout(timer.current);
    latest.current(next);
  };
  const p = { ...props, filter: draft, onChange: setFilterDraft, paneClass };
  const count = countClauses(draft);

  const switchMode = (m: Mode) => {
    if (m === "rql") props.onOpenRql?.();
    setMode(m);
  };

  const body = (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b p-3">
        <Tabs value={mode} onValueChange={(v) => switchMode(v as Mode)}>
          <TabsList>
            <TabsTrigger value="basic" className={TAB_ON}>
              {t("modes.basic")}
            </TabsTrigger>
            <TabsTrigger value="advanced" className={TAB_ON}>
              {t("modes.advanced")}
            </TabsTrigger>
            {!props.hideRql && (
              <TabsTrigger value="rql" className={TAB_ON}>
                {t("modes.rql")}
              </TabsTrigger>
            )}
          </TabsList>
        </Tabs>
      </div>

      {mode === "basic" &&
        (isBasic(draft) ? (
          <BasicPane {...p} />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            {t("advancedNotice")}{" "}
            <Button
              variant="link"
              className="h-auto p-0"
              onClick={() => switchMode("advanced")}
            >
              {t("modes.advanced")}
            </Button>
          </p>
        ))}
      {mode === "advanced" && (
        <AdvancedPane
          fields={props.fields}
          filter={draft}
          onChange={setFilterDraft}
          paneClass={paneClass}
        />
      )}
      {mode === "rql" && (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <RqlEditor
            value={props.rql ?? ""}
            onChange={props.onRqlChange ?? (() => {})}
            error={props.rqlError ?? null}
          />
        </div>
      )}

      <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/30 px-3 py-2">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="border border-rose-500/40 bg-rose-500/10 font-semibold text-rose-700 hover:bg-rose-600 hover:text-white disabled:border-transparent disabled:bg-transparent dark:text-rose-300"
            onClick={() => {
              setFilterDraft({});
              flush({});
            }}
            disabled={count === 0}
          >
            <Trash2 className="size-4" aria-hidden />
            {t("clearAll")}
          </Button>
        </div>
        <Button
          size="sm"
          className="min-w-24 bg-brand-primary text-brand-primary-foreground shadow-sm hover:bg-brand-primary/90"
          disabled={mode === "rql" && (props.rqlRunning ?? false)}
          onClick={async () => {
            if (mode === "rql") {
              const ok = await props.onRqlRun?.();
              if (ok !== false) setOpen(false);
              return;
            }
            flush();
            setOpen(false);
          }}
        >
          {t("apply")}
        </Button>
      </div>
    </>
  );

  if (isDialog) {
    return (
      <>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "cursor-pointer gap-1.5",
            count > 0 &&
              "border-brand-primary bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary hover:text-brand-primary-foreground",
          )}
          onClick={() => {
            setDraft(props.filter);
            setOpen(true);
          }}
        >
          <Filter className="size-4" aria-hidden />
          {t("button")}
          {count > 0 && (
            <span className="rounded-full bg-white px-1.5 text-xs font-semibold text-brand-primary-ink tabular-nums">
              {count}
            </span>
          )}
        </Button>
        <Dialog
          open={open}
          onOpenChange={(o) => {
            if (!o) setDraft(props.filter);
            setOpen(o);
          }}
        >
          <DialogContent
            closeClassName="rounded-full bg-rose-500/15 text-rose-600 hover:bg-rose-600 hover:text-white dark:text-rose-300"
            className="flex h-[min(40rem,90dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"
          >
            <DialogHeader className="sr-only">
              <DialogTitle>{t("button")}</DialogTitle>
              <DialogDescription>{t("dialogDescription")}</DialogDescription>
            </DialogHeader>
            {body}
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "cursor-pointer gap-1.5",
            count > 0 &&
              "border-brand-primary bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary hover:text-brand-primary-foreground",
          )}
        >
          <Filter className="size-4" aria-hidden />
          {t("button")}
          {count > 0 && (
            <span className="rounded-full bg-white px-1.5 text-xs font-semibold text-brand-primary-ink tabular-nums">
              {count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="flex w-[min(46rem,92vw)] flex-col overflow-hidden p-0"
      >
        {body}
      </PopoverContent>
    </Popover>
  );
}

function BasicPane({
  fields,
  filter,
  onChange,
  onTogglePin,
  paneClass,
}: Props & { paneClass: string }) {
  const t = useTranslations("qbank.filters");
  const active = new Set(clausesOf(filter).map((c) => c.field));
  // New fields join at the END of the list and nothing is re-sorted, so the list never jumps.
  const eligible = fields.filter((f) => f.pinned || active.has(f.key));
  const [order, setOrder] = useState<string[]>(() =>
    eligible.map((f) => f.key),
  );
  const known = order
    .map((k) => eligible.find((f) => f.key === k))
    .filter((f): f is FieldDescriptor => !!f);
  const shown = [...known, ...eligible.filter((f) => !order.includes(f.key))];
  const rest = fields.filter((f) => !shown.includes(f));
  const [selectedKey, setSelectedKey] = useState(
    shown[0]?.key ?? fields[0]?.key,
  );
  const [adding, setAdding] = useState(false);
  // A removed field leaves `shown`, so the editor falls back to the first field in the list.
  const current = shown.find((f) => f.key === selectedKey) ?? shown[0];
  const clause = current
    ? clausesOf(filter).find((c) => c.field === current.key)
    : undefined;

  return (
    <div
      className={cn(
        "grid grid-cols-[13rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]",
        paneClass,
      )}
    >
      <nav
        className="flex flex-col gap-0.5 overflow-y-auto border-r p-2"
        aria-label={t("barLabel")}
      >
        {shown.map((f) => (
          <div
            key={f.key}
            className={cn(
              "group flex items-center rounded-lg",
              f.key === current?.key &&
                "bg-brand-primary/15 font-semibold text-brand-primary-ink ring-1 ring-brand-primary/40 ",
            )}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm"
              onClick={() => setSelectedKey(f.key)}
            >
              <span className="truncate">{f.name}</span>
              {active.has(f.key) && (
                <span
                  className="ml-auto grid size-5 shrink-0 place-items-center rounded-full bg-brand-primary text-[11px] leading-none font-semibold text-white tabular-nums"
                  aria-label={t("active")}
                >
                  {clausesOf(filter).find((c) => c.field === f.key)?.values
                    .length || "•"}
                </span>
              )}
            </button>
            <TooltipProvider delayDuration={150}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="cursor-pointer text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive [@media(hover:none)]:opacity-100"
                    aria-label={t("removeField", { name: f.name })}
                    onClick={() => {
                      if (active.has(f.key))
                        onChange(removeClause(filter, f.key));
                      if (f.pinned) onTogglePin(f.key, false);
                    }}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">
                  {t("removeFieldTip")}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        ))}
        {rest.length > 0 && (
          <>
            <Button
              variant="outline"
              size="sm"
              className="mt-2 cursor-pointer justify-start gap-1.5 border-brand-primary/60 bg-brand-primary/10 font-semibold text-brand-primary-ink hover:bg-brand-primary hover:text-brand-primary-foreground "
              onClick={() => setAdding((v) => !v)}
            >
              <Plus className="size-4" aria-hidden />
              {t("addField")}
            </Button>
            {adding && (
              <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border">
                {rest.map((f) => (
                  <li key={f.key}>
                    <button
                      type="button"
                      className="w-full px-2 py-1.5 text-left text-sm hover:bg-muted"
                      onClick={() => {
                        onTogglePin(f.key, true);
                        setOrder((o) =>
                          o.includes(f.key) ? o : [...o, f.key],
                        );
                        setSelectedKey(f.key);
                        setAdding(false);
                      }}
                    >
                      {f.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </nav>
      <div className="flex min-h-0 min-w-0 flex-col overflow-hidden p-1">
        {current ? (
          <FieldEditor
            key={current.key}
            field={current}
            filter={filter}
            clause={clause}
            onChange={(n) => onChange(n)}
          />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">{t("noFields")}</p>
        )}
      </div>
    </div>
  );
}

// Advanced: any number of rules, joined by AND or OR. Each rule edits one field with the same editors as Basic.
function AdvancedPane({
  fields,
  filter,
  onChange,
  paneClass,
}: {
  fields: FieldDescriptor[];
  filter: FilterNode;
  onChange: (n: FilterNode) => void;
  paneClass: string;
}) {
  const t = useTranslations("qbank.filters");
  const joiner: "and" | "or" = filter.or ? "or" : "and";
  const nodes: FilterNode[] =
    filter.or ?? filter.and ?? (filter.field ? [filter] : []);
  const [openRule, setOpenRule] = useState<number | null>(null);
  const nameOf = useValueNames(
    fields,
    nodes.map((n) => n.field ?? ""),
  );

  const emit = (list: FilterNode[], j = joiner) =>
    onChange(list.length === 0 ? {} : { [j]: list });

  return (
    <div className={cn("space-y-2 overflow-y-auto p-3", paneClass)}>
      <div className="flex items-center gap-2 text-sm">
        <span>{t("matchRules")}</span>
        <Tabs
          value={joiner}
          onValueChange={(v) => emit(nodes, v as "and" | "or")}
        >
          <TabsList>
            <TabsTrigger value="and" className={TAB_ON}>
              {t("joinAnd")}
            </TabsTrigger>
            <TabsTrigger value="or" className={TAB_ON}>
              {t("joinOr")}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {nodes.map((node, i) => {
        const field = fields.find((f) => f.key === node.field);
        if (!field) return null;
        const single: FilterNode = { and: [node] };
        return (
          <div key={i} className="rounded-lg border">
            <div className="flex items-center gap-2 p-2">
              <select
                aria-label={t("field")}
                value={node.field}
                onChange={(e) =>
                  emit(
                    nodes.map((n, k) =>
                      k === i
                        ? { field: e.target.value, op: "in", values: [] }
                        : n,
                    ),
                  )
                }
                className="h-8 rounded-md border bg-background px-2 text-sm"
              >
                {fields.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.name}
                  </option>
                ))}
              </select>
              <Button
                variant="ghost"
                size="sm"
                className="min-w-0 flex-1 justify-start truncate"
                onClick={() => setOpenRule(openRule === i ? null : i)}
              >
                {node.op === "empty" || node.op === "not_empty"
                  ? t(node.op === "empty" ? "ops.empty" : "ops.notEmpty")
                  : (node.values?.length ?? 0) > 0
                    ? `${t(`opLabel.${node.op}` as "opLabel.in")} ${node.values?.map((v) => nameOf(node.field ?? "", v)).join(", ")}`
                    : t("chooseValues")}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("removeRule")}
                onClick={() => emit(nodes.filter((_, k) => k !== i))}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
            {openRule === i && (
              <div className="h-72 border-t">
                <FieldEditor
                  field={field}
                  filter={single}
                  clause={clausesOf(single)[0]}
                  onChange={(n) => {
                    const next = clausesOf(n).length
                      ? (n.and?.[0] ?? n)
                      : removeClause(single, field.key);
                    emit(
                      nodes.map((x, k) =>
                        k === i
                          ? next.field
                            ? next
                            : { field: field.key, op: "in", values: [] }
                          : x,
                      ),
                    );
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
      <Button
        variant="outline"
        size="sm"
        className="cursor-pointer gap-1.5 border-brand-primary/60 bg-brand-primary/10 font-semibold text-brand-primary-ink hover:bg-brand-primary hover:text-brand-primary-foreground "
        onClick={() => {
          const f = fields[0];
          if (!f) return;
          emit([...nodes, { field: f.key, op: "in", values: [] }]);
          setOpenRule(nodes.length);
        }}
      >
        <Plus className="size-4" aria-hidden />
        {t("addRule")}
      </Button>
    </div>
  );
}
