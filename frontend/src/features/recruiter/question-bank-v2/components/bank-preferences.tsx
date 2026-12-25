"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Pin,
  Save,
  Tag,
  Undo2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  listReusableBankTopics,
  reusableBankKeys,
} from "@/features/recruiter/reusable-bank/api/reusable-bank";
import { TopicPicker } from "@/features/recruiter/reusable-bank/components/topic-picker";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import {
  getFields,
  listLabels,
  qbankKeys,
  setPinnedFields,
  setPreferences,
} from "../api/qbank2";
import {
  REQUIRABLE_FIELDS,
  type BankOption,
  type BankPrefs,
  type FieldDescriptor,
  type LabelRef,
} from "../api/types";
import { useBankOptions, useBankPrefs } from "../hooks/use-bank-options";
import { dotStyle } from "../utils/colors";
import {
  OPTIONAL_COLUMNS,
  DEFAULT_COLUMNS,
  type ColumnKey,
} from "../utils/columns";
import { moveKey, toggleIn } from "../utils/options";
import { LabelChip } from "./label-chip";
import { LabelPicker } from "./label-picker";

const NONE = "__none__";
const SORT_FIELDS = ["updated", "created", "key", "used"] as const;
const PAGE_SIZES = [10, 25, 50, 100];

// ---- shared: save the preferences document ----

function usePrefsSave() {
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const t = useTranslations("qbank.settings.prefs");
  return useMutation({
    mutationFn: (next: BankPrefs) => setPreferences(next),
    onSuccess: (saved) => {
      cache.setQueryData(qbankKeys.prefs(user.id), saved);
      // The filter field order and the list view read these, so everything that depends on them reloads.
      void cache.invalidateQueries({ queryKey: qbankKeys.fields(user.id) });
      gooeyToast.success(t("saved"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
}

function Panel({
  title,
  description,
  icon,
  children,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-sm">
      <div className="flex items-start gap-3">
        {icon && (
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-primary/15 text-brand-primary-ink ">
            {icon}
          </span>
        )}
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-lg font-bold">{title}</h3>
          {description && (
            <p className="max-w-prose text-sm text-muted-foreground">
              {description}
            </p>
          )}
        </div>
      </div>
      {children}
    </section>
  );
}

function SaveBar({
  dirty,
  saving,
  onSave,
  onReset,
}: {
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onReset: () => void;
}) {
  const t = useTranslations("qbank.settings.prefs");
  return (
    <div
      className={cn(
        "sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-md transition-colors bg-card",
        dirty
          ? "border-brand-primary/60 bg-brand-primary/10 backdrop-blur"
          : "bg-card",
      )}
    >
      <span
        className={cn(
          "text-sm font-medium",
          dirty ? "text-brand-primary-ink " : "text-muted-foreground",
        )}
      >
        {dirty ? t("unsaved") : t("upToDate")}
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="cursor-pointer gap-1.5"
          disabled={!dirty || saving}
          onClick={onReset}
        >
          <Undo2 className="size-4" aria-hidden />
          {t("discard")}
        </Button>
        <Button
          type="button"
          className="cursor-pointer gap-1.5 bg-brand-primary font-semibold text-white hover:bg-brand-primary/90"
          disabled={!dirty || saving}
          onClick={onSave}
        >
          <Save className="size-4" aria-hidden />
          {t("save")}
        </Button>
      </div>
    </div>
  );
}

function PrefsLoading() {
  return (
    <div className="space-y-3" aria-busy>
      <Skeleton className="h-40 w-full rounded-2xl" />
      <Skeleton className="h-40 w-full rounded-2xl" />
    </div>
  );
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

// ---- new question: defaults and required fields ----

export function NewQuestionPrefs() {
  const { prefs, loaded } = useBankPrefs();
  if (!loaded) return <PrefsLoading />;
  // A newly saved document starts the form again from what was saved.
  return (
    <NewQuestionForm
      key={JSON.stringify([prefs.defaults, prefs.required])}
      prefs={prefs}
    />
  );
}

function NewQuestionForm({ prefs }: { prefs: BankPrefs }) {
  const t = useTranslations("qbank.settings.prefs");
  const tCreate = useTranslations("qbank.create");
  const user = useSessionUser();
  const bank = useBankOptions();
  const save = usePrefsSave();
  const topics = useQuery({
    queryKey: reusableBankKeys.topics(user.id),
    queryFn: ({ signal }) => listReusableBankTopics(signal),
    staleTime: 5 * 60_000,
  });
  const labelsQuery = useQuery({
    queryKey: qbankKeys.labels(user.id),
    queryFn: () => listLabels(),
    staleTime: 5 * 60_000,
  });

  const [defaults, setDefaults] = useState(prefs.defaults);
  const [required, setRequired] = useState(prefs.required);
  const dirty =
    !same(defaults, prefs.defaults) ||
    !same([...required].sort(), [...prefs.required].sort());
  const set = <K extends keyof BankPrefs["defaults"]>(
    k: K,
    v: BankPrefs["defaults"][K],
  ) => setDefaults((d) => ({ ...d, [k]: v }));

  const labels: LabelRef[] = (labelsQuery.data ?? [])
    .filter((l) => defaults.label_ids.includes(l.id))
    .map((l) => ({ id: l.id, name: l.name, slug: l.slug, color: l.color }));

  return (
    <div className="space-y-4">
      <Panel
        title={t("defaults.title")}
        description={t("defaults.description")}
        icon={<Pin className="size-4" aria-hidden />}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <PrefSelect
            label={tCreate("difficulty")}
            value={defaults.difficulty}
            options={bank.pickable("difficulty", defaults.difficulty)}
            nameOf={bank.nameOf}
            none={tCreate("none")}
            onChange={(v) => set("difficulty", v)}
          />
          <PrefSelect
            label={tCreate("type")}
            value={defaults.question_type}
            options={bank.pickable("question_type", defaults.question_type)}
            nameOf={bank.nameOf}
            none={tCreate("none")}
            onChange={(v) => set("question_type", v)}
          />
          <PrefSelect
            label={tCreate("level")}
            value={defaults.level_id}
            options={bank.pickable("seniority", defaults.level_id)}
            nameOf={bank.nameOf}
            none={tCreate("none")}
            onChange={(v) => set("level_id", v)}
          />
          <div className="space-y-1.5">
            <Label>{tCreate("topic")}</Label>
            <TopicPicker
              topics={topics.data ?? []}
              mode="id"
              value={defaults.topic_id}
              onChange={(id) => set("topic_id", id)}
              placeholder={tCreate("none")}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>{tCreate("labels")}</Label>
            <div className="flex flex-wrap items-center gap-1.5">
              {labels.map((l) => (
                <LabelChip
                  key={l.id}
                  name={l.name}
                  color={l.color}
                  onRemove={() =>
                    set(
                      "label_ids",
                      defaults.label_ids.filter((x) => x !== l.id),
                    )
                  }
                />
              ))}
              <LabelPicker
                value={labels}
                onChange={(ids) => set("label_ids", ids)}
              >
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 cursor-pointer gap-1"
                >
                  <Tag className="size-3.5" aria-hidden />
                  {tCreate("addLabel")}
                </Button>
              </LabelPicker>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="qb-pref-answer-time">
              {t("defaults.answerTime")}
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="qb-pref-answer-time"
                type="number"
                inputMode="numeric"
                min={30}
                max={600}
                step={10}
                className="w-28 tabular-nums"
                value={defaults.answer_time_seconds ?? ""}
                placeholder="—"
                onChange={(e) => {
                  const n =
                    e.target.value === "" ? null : Number(e.target.value);
                  set("answer_time_seconds", n);
                }}
              />
              <span className="text-xs text-muted-foreground">
                {t("defaults.answerTimeHint")}
              </span>
            </div>
            {defaults.answer_time_seconds !== null &&
              (defaults.answer_time_seconds < 30 ||
                defaults.answer_time_seconds > 600) && (
                <p className="text-xs text-destructive">
                  {t("defaults.answerTimeRange")}
                </p>
              )}
          </div>
        </div>
      </Panel>

      <Panel
        title={t("required.title")}
        description={t("required.description")}
      >
        <ul className="grid gap-2 sm:grid-cols-2">
          {REQUIRABLE_FIELDS.map((f) => {
            const on = required.includes(f);
            return (
              <li
                key={f}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors bg-card",
                  on
                    ? "border-brand-primary/60 bg-brand-primary/10"
                    : "hover:bg-muted/40",
                )}
              >
                <Label
                  htmlFor={`qb-required-${f}`}
                  className="min-w-0 cursor-pointer text-sm font-medium"
                >
                  {tCreate(f === "question_type" ? "type" : f)}
                </Label>
                <Switch
                  id={`qb-required-${f}`}
                  checked={on}
                  onCheckedChange={(v) => setRequired((r) => toggleIn(r, f, v))}
                />
              </li>
            );
          })}
        </ul>
      </Panel>

      <SaveBar
        dirty={dirty}
        saving={save.isPending}
        onSave={() => {
          const ans = defaults.answer_time_seconds;
          if (ans !== null && (ans < 30 || ans > 600)) return;
          save.mutate({ ...prefs, defaults, required });
        }}
        onReset={() => {
          setDefaults(prefs.defaults);
          setRequired(prefs.required);
        }}
      />
    </div>
  );
}

function PrefSelect({
  label,
  value,
  options,
  nameOf,
  none,
  onChange,
}: {
  label: string;
  value: string | null;
  options: BankOption[];
  nameOf: (o: BankOption) => string;
  none: string;
  onChange: (v: string | null) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select
        value={value ?? NONE}
        onValueChange={(v) => onChange(v === NONE ? null : v)}
      >
        <SelectTrigger className="cursor-pointer" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{none}</SelectItem>
          {options.map((o) => (
            <SelectItem key={o.key} value={o.key}>
              <span className="flex items-center gap-2">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={dotStyle(o.color)}
                  aria-hidden
                />
                {nameOf(o)}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

// ---- list view: page size, sort, columns ----

export function ListViewPrefs() {
  const { prefs, loaded } = useBankPrefs();
  if (!loaded) return <PrefsLoading />;
  return <ListViewForm key={JSON.stringify(prefs.view)} prefs={prefs} />;
}

function ListViewForm({ prefs }: { prefs: BankPrefs }) {
  const t = useTranslations("qbank.settings.prefs");
  const tCols = useTranslations("qbank.list.columns");
  const save = usePrefsSave();
  const [view, setView] = useState(prefs.view);
  const dirty = !same(view, prefs.view);
  const columns = new Set(view.columns);
  const setColumn = (c: ColumnKey, on: boolean) =>
    setView((v) => ({
      ...v,
      columns: OPTIONAL_COLUMNS.filter((x) =>
        x === c ? on : v.columns.includes(x),
      ),
    }));

  return (
    <div className="space-y-4">
      <Panel title={t("view.title")} description={t("view.description")}>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="qb-pref-page-size">{t("view.pageSize")}</Label>
            <Select
              value={String(view.page_size)}
              onValueChange={(v) =>
                setView((s) => ({ ...s, page_size: Number(v) }))
              }
            >
              <SelectTrigger id="qb-pref-page-size" className="cursor-pointer">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="qb-pref-sort">{t("view.sortBy")}</Label>
            <Select
              value={view.sort_field}
              onValueChange={(v) => setView((s) => ({ ...s, sort_field: v }))}
            >
              <SelectTrigger id="qb-pref-sort" className="cursor-pointer">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_FIELDS.map((f) => (
                  <SelectItem key={f} value={f}>
                    {t(`view.sortFields.${f}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t("view.direction")}</Label>
            <div
              className="flex gap-2"
              role="group"
              aria-label={t("view.direction")}
            >
              {(["desc", "asc"] as const).map((d) => (
                <Button
                  key={d}
                  type="button"
                  variant="outline"
                  aria-pressed={view.sort_dir === d}
                  className={cn(
                    "flex-1 cursor-pointer gap-1.5",
                    view.sort_dir === d &&
                      "border-brand-primary/60 bg-brand-primary/15 font-semibold text-brand-primary-ink ",
                  )}
                  onClick={() => setView((s) => ({ ...s, sort_dir: d }))}
                >
                  {d === "desc" ? (
                    <ArrowDown className="size-4" aria-hidden />
                  ) : (
                    <ArrowUp className="size-4" aria-hidden />
                  )}
                  {t(`view.${d}`)}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </Panel>

      <Panel
        title={t("view.columnsTitle")}
        description={t("view.columnsDescription")}
      >
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <li className="flex items-center gap-2.5 rounded-xl border bg-muted/30 px-3 py-2.5 text-sm text-muted-foreground">
            <Checkbox checked disabled aria-label={tCols("summary")} />
            {tCols("summary")}
            <Badge variant="outline" className="ml-auto text-xs">
              {t("view.alwaysOn")}
            </Badge>
          </li>
          {OPTIONAL_COLUMNS.map((c) => (
            <li
              key={c}
              className={cn(
                "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition-colors bg-card",
                columns.has(c)
                  ? "border-brand-primary/60 bg-brand-primary/10"
                  : "hover:bg-muted/40",
              )}
            >
              <Checkbox
                id={`qb-col-${c}`}
                checked={columns.has(c)}
                onCheckedChange={(on) => setColumn(c, on === true)}
              />
              <Label
                htmlFor={`qb-col-${c}`}
                className="min-w-0 flex-1 cursor-pointer"
              >
                {tCols(c)}
              </Label>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="cursor-pointer gap-1.5 text-brand-primary-ink hover:bg-brand-primary/10 "
          onClick={() => setView((s) => ({ ...s, columns: DEFAULT_COLUMNS }))}
        >
          <Undo2 className="size-3.5" aria-hidden />
          {tCols("reset")}
        </Button>
      </Panel>

      <SaveBar
        dirty={dirty}
        saving={save.isPending}
        onSave={() => save.mutate({ ...prefs, view })}
        onReset={() => setView(prefs.view)}
      />
    </div>
  );
}

// ---- filter fields: which fields the filter offers, in which order, and which start on screen ----

type FieldRow = {
  key: string;
  name: string;
  source: "builtin" | "custom";
  available: boolean;
  pinned: boolean;
};

export function FilterFieldsPrefs() {
  const user = useSessionUser();
  const { prefs, loaded } = useBankPrefs();
  const fieldsQuery = useQuery({
    queryKey: qbankKeys.fields(user.id),
    queryFn: ({ signal }) => getFields(signal),
    staleTime: 5 * 60_000,
  });
  const fromServer = useMemo<FieldRow[]>(
    () =>
      (fieldsQuery.data ?? []).map((f: FieldDescriptor) => ({
        key: f.key,
        name: f.name,
        source: f.source,
        available: !f.hidden,
        pinned: f.pinned,
      })),
    [fieldsQuery.data],
  );
  if (!loaded || fieldsQuery.isLoading) return <PrefsLoading />;
  if (fieldsQuery.isError)
    return (
      <ErrorState
        variant="compact"
        onRetry={() => void fieldsQuery.refetch()}
      />
    );
  return (
    <FilterFieldsForm
      key={JSON.stringify(fromServer)}
      prefs={prefs}
      fromServer={fromServer}
    />
  );
}

function FilterFieldsForm({
  prefs,
  fromServer,
}: {
  prefs: BankPrefs;
  fromServer: FieldRow[];
}) {
  const t = useTranslations("qbank.settings.prefs.filters");
  const tPrefs = useTranslations("qbank.settings.prefs");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [rows, setRows] = useState<FieldRow[]>(fromServer);
  const dirty = !same(rows, fromServer);

  const save = useMutation({
    mutationFn: async () => {
      const pinned = rows
        .filter((r) => r.pinned && r.available)
        .map((r) => r.key);
      const saved = await setPreferences({
        ...prefs,
        filter_fields: {
          order: rows.map((r) => r.key),
          hidden: rows.filter((r) => !r.available).map((r) => r.key),
        },
      });
      await setPinnedFields(pinned);
      return saved;
    },
    onSuccess: (saved) => {
      cache.setQueryData(qbankKeys.prefs(user.id), saved);
      void cache.invalidateQueries({ queryKey: qbankKeys.fields(user.id) });
      gooeyToast.success(tPrefs("saved"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const keys = rows.map((r) => r.key);
    const next = moveKey(
      keys,
      keys.indexOf(String(e.active.id)),
      keys.indexOf(String(e.over.id)),
    );
    setRows(next.map((k) => rows.find((r) => r.key === k)!));
  };
  const patch = (key: string, p: Partial<FieldRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  return (
    <div className="space-y-4">
      <Panel title={t("title")} description={t("description")}>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={rows.map((r) => r.key)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="space-y-2">
              {rows.map((r) => (
                <FilterFieldRow
                  key={r.key}
                  row={r}
                  onChange={(p) => patch(r.key, p)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
        <p className="text-xs text-muted-foreground">{t("footnote")}</p>
      </Panel>
      <SaveBar
        dirty={dirty}
        saving={save.isPending}
        onSave={() => save.mutate()}
        onReset={() => setRows(fromServer)}
      />
    </div>
  );
}

function FilterFieldRow({
  row,
  onChange,
}: {
  row: FieldRow;
  onChange: (p: Partial<FieldRow>) => void;
}) {
  const t = useTranslations("qbank.settings.prefs.filters");
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: row.key });
  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition: transition,
      }}
      className={cn(
        "flex min-h-14 items-center gap-3 rounded-xl border bg-card px-3 py-2 shadow-xs transition-colors hover:bg-muted/40",
        !row.available && "bg-muted/30",
        isDragging && "relative z-10 shadow-lg ring-2 ring-brand-primary/40",
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t("drag", { name: row.name })}
        title={t("dragHint")}
        className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-brand-primary/10 hover:text-brand-primary-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing dark:hover:text-brand-primary-ink"
      >
        <GripVertical className="size-4" aria-hidden />
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span
          className={cn(
            "truncate text-sm font-medium",
            !row.available && "text-muted-foreground",
          )}
          title={row.name}
        >
          {row.name}
        </span>
        {row.source === "custom" && (
          <Badge className="shrink-0 border-0 bg-brand-primary/15 text-xs text-brand-primary-ink ">
            {t("custom")}
          </Badge>
        )}
      </div>
      <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium">
        <span className="hidden sm:inline">{t("available")}</span>
        <Switch
          checked={row.available}
          aria-label={t("availableAria", { name: row.name })}
          onCheckedChange={(on) =>
            onChange({ available: on, pinned: on ? row.pinned : false })
          }
        />
      </label>
      <label
        className={cn(
          "flex shrink-0 items-center gap-2 text-xs font-medium",
          row.available ? "cursor-pointer" : "cursor-not-allowed opacity-50",
        )}
        title={row.available ? undefined : t("pinNeedsAvailable")}
      >
        <span className="hidden sm:inline">{t("pinned")}</span>
        <Switch
          checked={row.pinned && row.available}
          disabled={!row.available}
          aria-label={t("pinnedAria", { name: row.name })}
          onCheckedChange={(on) => onChange({ pinned: on })}
        />
      </label>
    </li>
  );
}
