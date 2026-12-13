"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { motion, useReducedMotion } from "motion/react";
import { gooeyToast } from "goey-toast";
import {
  Archive,
  Calendar,
  CircleDot,
  FilePlus2,
  FolderTree,
  Gauge,
  GraduationCap,
  Hash,
  Link2,
  List,
  ListChecks,
  Pencil,
  Plus,
  Shapes,
  SlidersHorizontal,
  Table2,
  Tags,
  ToggleLeft,
  Trash2,
  Type as TypeIcon,
  X,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import {
  createCustomField,
  createLabel,
  deleteCustomField,
  listCustomFields,
  listLabels,
  qbankKeys,
  updateCustomField,
  updateLabel,
  deleteLabel,
} from "../api/qbank2";
import {
  OPTION_KINDS,
  type FieldDefinition,
  type Label as LabelModel,
  type OptionKind,
} from "../api/types";
import {
  ListViewPrefs,
  NewQuestionPrefs,
  FilterFieldsPrefs,
} from "./bank-preferences";
import { OptionsManager } from "./options-manager";
import { TopicsManager } from "./topics-manager";
import { ColorField } from "./color-field";
import { LabelChip } from "./label-chip";
import { UsageBanner } from "./usage-banner";

// Everything about how the bank is organised and behaves, grouped: the lists questions are filed under, the values
// each question can take, and the account preferences. The Admin console reuses the label and field panels.
const GROUPS = [
  { id: "organise", tabs: ["topics", "labels", "fields"] },
  {
    id: "values",
    tabs: [
      "status",
      "difficulty",
      "question_type",
      "seniority",
      "archive_reason",
    ],
  },
  { id: "preferences", tabs: ["new", "view", "filters"] },
] as const;
// Each panel eases in when its tab opens (tw-animate-css); users who prefer less motion get none.
const PANEL =
  "data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-right-3 data-[state=active]:duration-300 motion-reduce:animate-none";
type SettingsTab = (typeof GROUPS)[number]["tabs"][number];
const ALL_TABS: SettingsTab[] = GROUPS.flatMap((g) => [...g.tabs]);
const TAB_ICON: Record<SettingsTab, LucideIcon> = {
  topics: FolderTree,
  labels: Tags,
  fields: ListChecks,
  status: CircleDot,
  difficulty: Gauge,
  question_type: Shapes,
  seniority: GraduationCap,
  archive_reason: Archive,
  new: FilePlus2,
  view: Table2,
  filters: SlidersHorizontal,
};
const isOptionKind = (tab: SettingsTab): tab is OptionKind =>
  (OPTION_KINDS as readonly string[]).includes(tab);

export function BankSettings() {
  const t = useTranslations("qbank.settings");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const requested = params.get("tab") as SettingsTab | null;
  const tab: SettingsTab =
    requested && ALL_TABS.includes(requested) ? requested : "topics";
  const reduceMotion = useReducedMotion() ?? false;
  const setTab = (next: string) =>
    router.replace(`${pathname}?tab=${next}`, { scroll: false });
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/recruiter/question-bank", label: t("back") }}
        title={t("title")}
        description={t("description")}
      />
      <UsageBanner />
      <Tabs
        value={tab}
        onValueChange={setTab}
        orientation="vertical"
        className="flex-col gap-6 md:flex-row"
      >
        <TabsList
          aria-label={t("title")}
          className="h-auto w-full shrink-0 flex-row flex-nowrap items-stretch justify-start gap-4 overflow-x-auto rounded-xl bg-brand-secondary/40 p-2 md:w-60 md:flex-col md:self-start md:overflow-visible"
        >
          {GROUPS.map((g) => (
            <div
              key={g.id}
              className="flex shrink-0 flex-row gap-1 md:w-full md:flex-col"
            >
              <span className="hidden px-3 pt-1 pb-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase md:block">
                {t(`groups.${g.id}`)}
              </span>
              {g.tabs.map((id) => {
                const Icon = TAB_ICON[id];
                return (
                  <TabsTrigger
                    key={id}
                    value={id}
                    className="group/tab relative h-9 w-auto shrink-0 cursor-pointer justify-start gap-2 bg-transparent px-3 transition-colors duration-200 hover:bg-brand-secondary hover:text-brand-secondary-foreground data-active:bg-transparent data-active:text-brand-primary-foreground data-active:shadow-none md:w-full dark:data-active:bg-transparent"
                  >
                    {tab === id && (
                      <motion.span
                        layoutId="bank-settings-tab"
                        className="absolute inset-0 rounded-md bg-brand-primary shadow-sm"
                        transition={
                          reduceMotion
                            ? { duration: 0 }
                            : { type: "spring", stiffness: 500, damping: 38 }
                        }
                        aria-hidden
                      />
                    )}
                    <Icon
                      className="relative size-4 shrink-0 transition-transform duration-200 group-hover/tab:scale-110"
                      aria-hidden
                    />
                    <span className="relative truncate">{t(`tabs.${id}`)}</span>
                  </TabsTrigger>
                );
              })}
            </div>
          ))}
        </TabsList>
        <div className="min-w-0 flex-1">
          <TabsContent value="topics" className={PANEL}>
            <TopicsManager />
          </TabsContent>
          <TabsContent value="labels" className={PANEL}>
            <LabelsManager scope="owner" />
          </TabsContent>
          <TabsContent value="fields" className={PANEL}>
            <FieldsManager scope="owner" />
          </TabsContent>
          {ALL_TABS.filter(isOptionKind).map((kind) => (
            <TabsContent key={kind} value={kind} className={PANEL}>
              <OptionsManager kind={kind} />
            </TabsContent>
          ))}
          <TabsContent value="new" className={PANEL}>
            <NewQuestionPrefs />
          </TabsContent>
          <TabsContent value="view" className={PANEL}>
            <ListViewPrefs />
          </TabsContent>
          <TabsContent value="filters" className={PANEL}>
            <FilterFieldsPrefs />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

type Api = {
  listLabels: () => Promise<LabelModel[]>;
  createLabel: (b: { name: string; color?: string }) => Promise<LabelModel>;
  updateLabel: (
    id: string,
    b: { name?: string; color?: string; archived?: boolean },
  ) => Promise<LabelModel>;
  deleteLabel: (id: string) => Promise<{ questions_detached: number }>;
};

export function LabelsManager({
  scope,
  api,
}: {
  scope: "owner" | "system";
  api?: Api;
}) {
  const t = useTranslations("qbank.settings.labels");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const a: Api = api ?? {
    listLabels: () => listLabels(true),
    createLabel,
    updateLabel,
    deleteLabel,
  };
  const key = [...qbankKeys.labels(user.id), scope] as const;
  const labels = useQuery({ queryKey: key, queryFn: () => a.listLabels() });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: qbankKeys.labels(user.id) });
    void cache.invalidateQueries({ queryKey: qbankKeys.all(user.id) });
  };

  const [name, setName] = useState("");
  const [color, setColor] = useState<string>("gray");
  const [editing, setEditing] = useState<LabelModel | null>(null);
  const [deleting, setDeleting] = useState<LabelModel | null>(null);

  const create = useMutation({
    mutationFn: () => a.createLabel({ name: name.trim(), color }),
    onSuccess: () => {
      setName("");
      refresh();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  const update = useMutation({
    mutationFn: (v: {
      id: string;
      body: { name?: string; color?: string; archived?: boolean };
    }) => a.updateLabel(v.id, v.body),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (l: LabelModel) => a.deleteLabel(l.id),
    onSuccess: (r) => {
      setDeleting(null);
      gooeyToast.success(t("deleted", { count: r?.questions_detached ?? 0 }));
      refresh();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const rows = (labels.data ?? []).filter((l) =>
    scope === "owner" ? true : l.system,
  );
  return (
    <section
      className="space-y-3 rounded-xl border p-4"
      aria-labelledby="qb-labels-h"
    >
      <div>
        <h2 id="qb-labels-h" className="text-base font-semibold">
          {t("title")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {scope === "owner" ? t("description") : t("systemDescription")}
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-2 rounded-xl bg-muted/40 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate();
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="qb-label-name">{t("name")}</Label>
          <Input
            id="qb-label-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={32}
            className="w-56"
          />
        </div>
        <ColorField value={color} onChange={setColor} label={t("color")} />
        <Button
          type="submit"
          disabled={!name.trim() || create.isPending}
          className="gap-1.5 bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
        >
          <Plus className="size-4" aria-hidden />
          {t("create")}
        </Button>
      </form>

      {labels.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((l) => (
            <li
              key={l.id}
              className={cn(
                "flex flex-wrap items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50",
                l.archived_at && "opacity-60",
              )}
            >
              <LabelChip name={l.name} color={l.color} />
              {l.system && scope === "owner" && (
                <Badge variant="outline">{t("system")}</Badge>
              )}
              {l.archived_at && (
                <Badge variant="outline">{t("archived")}</Badge>
              )}
              <span className="text-xs text-muted-foreground tabular-nums">
                {t("usage", { count: l.usage_count })}
              </span>
              <div className="ml-auto flex gap-1">
                {(!l.system || scope === "system") && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      className="cursor-pointer gap-1"
                      onClick={() => setEditing(l)}
                    >
                      <Pencil className="size-3.5" aria-hidden />
                      {t("edit")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="cursor-pointer gap-1 text-rose-600 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-300"
                      onClick={() => setDeleting(l)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                      {t("delete")}
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <EditLabelDialog
        label={editing}
        onClose={() => setEditing(null)}
        onSave={(body) => editing && update.mutate({ id: editing.id, body })}
        busy={update.isPending}
      />
      <Dialog
        open={!!deleting}
        onOpenChange={(o) => !o && !remove.isPending && setDeleting(null)}
      >
        <DialogContent closeClassName="rounded-full bg-rose-500/15 text-rose-600 hover:bg-rose-600 hover:text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
              <Trash2 className="size-5" aria-hidden />
              {t("deleteTitle", { name: deleting?.name ?? "" })}
            </DialogTitle>
            <DialogDescription>
              {t("deleteBody", { count: deleting?.usage_count ?? 0 })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleting(null)}
              disabled={remove.isPending}
            >
              {t("cancel")}
            </Button>
            <Button
              className="gap-1.5 bg-rose-600 text-white hover:bg-rose-500"
              disabled={remove.isPending}
              onClick={() => deleting && remove.mutate(deleting)}
            >
              <Trash2 className="size-4" aria-hidden />
              {t("deleteConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function EditLabelDialog({
  label,
  onClose,
  onSave,
  busy,
}: {
  label: LabelModel | null;
  onClose: () => void;
  onSave: (b: { name?: string; color?: string }) => void;
  busy: boolean;
}) {
  const t = useTranslations("qbank.settings.labels");
  return (
    <Dialog open={!!label} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {label && (
          <EditLabelForm
            key={label.id}
            label={label}
            onClose={onClose}
            onSave={onSave}
            busy={busy}
            title={t("editTitle")}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditLabelForm({
  label,
  onClose,
  onSave,
  busy,
  title,
}: {
  label: LabelModel;
  onClose: () => void;
  onSave: (b: { name?: string; color?: string }) => void;
  busy: boolean;
  title: string;
}) {
  const t = useTranslations("qbank.settings.labels");
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{t("renameHint")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="qb-label-edit">{t("name")}</Label>
          <Input
            id="qb-label-edit"
            value={name}
            maxLength={32}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <ColorField value={color} onChange={setColor} label={t("color")} />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button
          disabled={busy || !name.trim()}
          onClick={() => onSave({ name: name.trim(), color })}
        >
          {t("save")}
        </Button>
      </DialogFooter>
    </>
  );
}

// ---- custom fields ----

type FieldApi = {
  list: () => Promise<FieldDefinition[]>;
  create: typeof createCustomField;
  update: typeof updateCustomField;
  remove?: typeof deleteCustomField;
};

const TYPE_ICON: Record<string, LucideIcon> = {
  text: TypeIcon,
  number: Hash,
  select: List,
  multi_select: ListChecks,
  date: Calendar,
  boolean: ToggleLeft,
  url: Link2,
};

const FIELD_TYPES = [
  "text",
  "number",
  "select",
  "multi_select",
  "date",
  "boolean",
  "url",
] as const;

export function FieldsManager({
  scope,
  api,
}: {
  scope: "owner" | "system";
  api?: FieldApi;
}) {
  const t = useTranslations("qbank.settings.fields");
  const tType = useTranslations("qbank.settings.fieldTypes");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const a: FieldApi = api ?? {
    list: () => listCustomFields(true),
    create: createCustomField,
    update: updateCustomField,
    remove: deleteCustomField,
  };
  const fields = useQuery({
    queryKey: [...qbankKeys.customFields(user.id), scope],
    queryFn: () => a.list(),
  });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: qbankKeys.customFields(user.id) });
    void cache.invalidateQueries({ queryKey: qbankKeys.fields(user.id) });
    // Every question shows the field and values change on edit or delete, so open questions and lists reload too.
    void cache.invalidateQueries({ queryKey: qbankKeys.all(user.id) });
  };

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FieldDefinition | null>(null);
  const [deleting, setDeleting] = useState<FieldDefinition | null>(null);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [type, setType] = useState<(typeof FIELD_TYPES)[number]>("select");
  const [optionsText, setOptionsText] = useState("");
  const [required, setRequired] = useState(false);

  const create = useMutation({
    mutationFn: () =>
      a.create({
        key: key.trim(),
        name: name.trim(),
        type,
        required,
        options:
          type === "select" || type === "multi_select"
            ? optionsText
                .split("\n")
                .map((o) => o.trim())
                .filter(Boolean)
                .map((label) => ({ label }))
            : undefined,
      }),
    onSuccess: () => {
      setOpen(false);
      setName("");
      setKey("");
      setOptionsText("");
      setRequired(false);
      refresh();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  const edit = useMutation({
    mutationFn: (v: {
      id: string;
      body: Parameters<typeof updateCustomField>[1];
    }) => a.update(v.id, v.body),
    onSuccess: () => {
      setEditing(null);
      refresh();
      gooeyToast.success(t("saved"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (f: FieldDefinition) =>
      a.remove ? a.remove(f.id) : Promise.reject(new Error("unsupported")),
    onSuccess: (r) => {
      setDeleting(null);
      refresh();
      gooeyToast.success(t("deleted", { count: r?.questions_cleared ?? 0 }));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const rows = (fields.data ?? []).filter((f) =>
    scope === "owner" ? true : f.system,
  );
  return (
    <section
      className="space-y-3 rounded-xl border p-4"
      aria-labelledby="qb-fields-h"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="qb-fields-h" className="text-base font-semibold">
            {t("title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <Button size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden />
          {t("create")}
        </Button>
      </div>
      {fields.isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((f) => (
            <li
              key={f.id}
              className="flex flex-wrap items-center gap-3 px-3 py-3 transition-colors hover:bg-muted/50"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-primary/15 text-brand-primary-ink ">
                {(() => {
                  const Icon = TYPE_ICON[f.type] ?? TypeIcon;
                  return <Icon className="size-4" aria-hidden />;
                })()}
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{f.name}</span>
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                    cf.{f.key}
                  </code>
                  <Badge variant="outline">{tType(f.type)}</Badge>
                  {f.required && (
                    <Badge className="border-0 bg-amber-500/15 text-amber-800 dark:text-amber-200">
                      {t("requiredBadge")}
                    </Badge>
                  )}
                  {f.system && scope === "owner" && (
                    <Badge variant="outline">{t("system")}</Badge>
                  )}
                </div>
                {f.options.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {f.options.slice(0, 6).map((o) => (
                      <span
                        key={o.id}
                        className="rounded-full bg-brand-primary/10 px-2 py-0.5 text-xs font-medium text-brand-primary-ink "
                      >
                        {o.label}
                      </span>
                    ))}
                    {f.options.length > 6 && (
                      <span className="text-xs text-muted-foreground">
                        +{f.options.length - 6}
                      </span>
                    )}
                  </div>
                )}
              </div>
              {(!f.system || scope === "system") && (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="cursor-pointer gap-1.5 border-brand-primary/60 bg-brand-primary/10 font-semibold text-brand-primary-ink hover:bg-brand-primary hover:text-brand-primary-foreground "
                    onClick={() => setEditing(f)}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                    {t("edit")}
                  </Button>
                  {a.remove && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="cursor-pointer gap-1.5 border-rose-500/50 bg-rose-500/10 font-semibold text-rose-700 hover:bg-rose-600 hover:text-white dark:text-rose-300"
                      onClick={() => setDeleting(f)}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                      {t("delete")}
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("createTitle")}</DialogTitle>
            <DialogDescription>{t("createHint")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="qb-field-name">{t("name")}</Label>
              <Input
                id="qb-field-name"
                value={name}
                maxLength={40}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!key || key === slug(name)) setKey(slug(e.target.value));
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qb-field-key">{t("key")}</Label>
              <Input
                id="qb-field-key"
                value={key}
                maxLength={32}
                onChange={(e) => setKey(e.target.value)}
                className="font-mono"
              />
              <p className="text-xs text-muted-foreground">{t("keyHint")}</p>
            </div>
            <div className="space-y-1">
              <Label>{t("type")}</Label>
              <Select
                value={type}
                onValueChange={(v) =>
                  setType(v as (typeof FIELD_TYPES)[number])
                }
              >
                <SelectTrigger aria-label={t("type")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FIELD_TYPES.map((f) => (
                    <SelectItem key={f} value={f}>
                      {tType(f)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(type === "select" || type === "multi_select") && (
              <div className="space-y-1">
                <Label htmlFor="qb-field-options">{t("options")}</Label>
                <textarea
                  id="qb-field-options"
                  rows={4}
                  value={optionsText}
                  onChange={(e) => setOptionsText(e.target.value)}
                  className="w-full rounded-md border bg-background p-2 text-sm"
                />
                <p className="text-xs text-muted-foreground">
                  {t("optionsHint")}
                </p>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={required}
                onCheckedChange={(c) => setRequired(c === true)}
              />
              {t("required")}
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button
              disabled={!name.trim() || !key.trim() || create.isPending}
              onClick={() => create.mutate()}
            >
              {t("createConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <EditFieldDialog
        field={editing}
        busy={edit.isPending}
        onClose={() => setEditing(null)}
        onSave={(body) => editing && edit.mutate({ id: editing.id, body })}
      />
      <Dialog
        open={!!deleting}
        onOpenChange={(o) => !o && !remove.isPending && setDeleting(null)}
      >
        <DialogContent closeClassName="rounded-full bg-rose-500/15 text-rose-600 hover:bg-rose-600 hover:text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
              <Trash2 className="size-5" aria-hidden />
              {t("deleteTitle", { name: deleting?.name ?? "" })}
            </DialogTitle>
            <DialogDescription>{t("deleteBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleting(null)}
              disabled={remove.isPending}
            >
              {t("cancel")}
            </Button>
            <Button
              className="gap-1.5 bg-rose-600 text-white hover:bg-rose-500"
              disabled={remove.isPending}
              onClick={() => deleting && remove.mutate(deleting)}
            >
              <Trash2 className="size-4" aria-hidden />
              {t("deleteConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function EditFieldDialog({
  field,
  busy,
  onClose,
  onSave,
}: {
  field: FieldDefinition | null;
  busy: boolean;
  onClose: () => void;
  onSave: (b: {
    name: string;
    required: boolean;
    options?: { id: string; label: string; color?: string }[];
  }) => void;
}) {
  return (
    <Dialog open={!!field} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeClassName="rounded-full bg-rose-500/15 text-rose-600 hover:bg-rose-600 hover:text-white">
        {field && (
          <EditFieldForm
            key={field.id}
            field={field}
            busy={busy}
            onClose={onClose}
            onSave={onSave}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditFieldForm({
  field,
  busy,
  onClose,
  onSave,
}: {
  field: FieldDefinition;
  busy: boolean;
  onClose: () => void;
  onSave: (b: {
    name: string;
    required: boolean;
    options?: { id: string; label: string; color?: string }[];
  }) => void;
}) {
  const t = useTranslations("qbank.settings.fields");
  const tType = useTranslations("qbank.settings.fieldTypes");
  const [name, setName] = useState(field.name);
  const [required, setRequired] = useState(field.required);
  const [options, setOptions] = useState(field.options.map((o) => ({ ...o })));
  const isSelect = field.type === "select" || field.type === "multi_select";
  const valid =
    name.trim() !== "" &&
    (!isSelect || options.every((o) => o.label.trim() !== ""));
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("editTitle")}</DialogTitle>
        <DialogDescription>{t("editHint")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="qb-field-edit-name">{t("name")}</Label>
          <Input
            id="qb-field-edit-name"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
            cf.{field.key}
          </code>
          <Badge variant="outline">{tType(field.type)}</Badge>
        </div>
        {isSelect && (
          <div className="space-y-2">
            <Label>{t("options")}</Label>
            <ul className="max-h-60 space-y-1.5 overflow-y-auto">
              {options.map((o, i) => (
                <li key={o.id || i} className="flex items-center gap-2">
                  <Input
                    value={o.label}
                    maxLength={40}
                    aria-label={t("options")}
                    onChange={(e) =>
                      setOptions((all) =>
                        all.map((x, k) =>
                          k === i ? { ...x, label: e.target.value } : x,
                        ),
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    className="cursor-pointer text-rose-600 hover:bg-rose-500/15"
                    aria-label={t("removeOption")}
                    title={t("removeOption")}
                    onClick={() =>
                      setOptions((all) => all.filter((_, k) => k !== i))
                    }
                  >
                    <X className="size-4" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="cursor-pointer gap-1.5 border-brand-primary/60 bg-brand-primary/10 font-semibold text-brand-primary-ink hover:bg-brand-primary hover:text-brand-primary-foreground "
              onClick={() =>
                setOptions((all) => [...all, { id: "", label: "" }])
              }
            >
              <Plus className="size-4" aria-hidden />
              {t("addOption")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t("removeOptionHint")}
            </p>
          </div>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox
            checked={required}
            onCheckedChange={(c) => setRequired(c === true)}
          />
          {t("required")}
        </label>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          {t("cancel")}
        </Button>
        <Button
          className="bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
          disabled={!valid || busy}
          onClick={() =>
            onSave({
              name: name.trim(),
              required,
              options: isSelect
                ? (options.map((o) => ({
                    id: o.id || undefined,
                    label: o.label.trim(),
                    color: o.color,
                  })) as never)
                : undefined,
            })
          }
        >
          {t("saveChanges")}
        </Button>
      </DialogFooter>
    </>
  );
}

function slug(v: string): string {
  return v
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
}
