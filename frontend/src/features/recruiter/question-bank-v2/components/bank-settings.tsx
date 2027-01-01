"use client";

import { useAtLimit } from "./usage-banner";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { motion, useReducedMotion } from "motion/react";
import { gooeyToast } from "@/components/ui/goey-toaster";
import {
  ChevronDown,
  FilePlus2,
  FolderTree,
  Gauge,
  GraduationCap,
  Palette,
  LayoutList,
  ListChecks,
  Pencil,
  Plus,
  Shapes,
  SlidersHorizontal,
  Tags,
  Trash2,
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
import { FieldError } from "@/components/ui/field";
import { useServerFieldErrors } from "@/lib/forms/use-server-field-errors";
import { onlyFields } from "@/lib/forms/server-field-errors";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import { invalidateQuestionBankCaches } from "../api/invalidate";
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
  FilterFieldsPrefs,
  ListViewPrefs,
  NewQuestionPrefs,
} from "./bank-preferences";
import { GradeColourSettings } from "@/features/report/components/grade-colour-settings";
import { OptionsManager } from "./options-manager";
import { TopicsManager } from "./topics-manager";
import { ColorField } from "./color-field";
import { LabelChip } from "./label-chip";
import { UsageBanner } from "./usage-banner";
import { routes } from "@/config/routes";

// Everything about how the bank is organised and behaves, grouped: the lists questions are filed under, the values
// each question can take, and the account preferences. The Admin console reuses the label and field panels.
const GROUPS = [
  { id: "organise", tabs: ["topics", "labels", "fields"] },
  {
    id: "values",
    tabs: ["difficulty", "question_type", "seniority", "grades"],
  },
  {
    id: "preferences",
    tabs: ["new", "view", "filters"],
  },
] as const;
// Each panel eases in when its tab opens (tw-animate-css); users who prefer less motion get none.
const PANEL =
  "data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-right-3 data-[state=active]:duration-(--duration-fast) motion-reduce:animate-none";
type SettingsTab = (typeof GROUPS)[number]["tabs"][number];
const ALL_TABS: SettingsTab[] = GROUPS.flatMap((g) => [...g.tabs]);
const TAB_ICON: Record<SettingsTab, LucideIcon> = {
  topics: FolderTree,
  labels: Tags,
  fields: ListChecks,
  difficulty: Gauge,
  question_type: Shapes,
  seniority: GraduationCap,
  grades: Palette,
  new: FilePlus2,
  view: LayoutList,
  filters: SlidersHorizontal,
};
const isOptionKind = (
  tab: SettingsTab,
): tab is Extract<SettingsTab, OptionKind> =>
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
  // Each group is a menu that folds away; the group holding the open page never folds.
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const setTab = (next: string) =>
    router.replace(`${pathname}?tab=${next}`, { scroll: false });
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: routes.recruiter.questionBank, label: t("back") }}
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
        {/* One tablist per group: a tablist may only hold tabs, so the group's fold button sits beside it. */}
        <nav
          aria-label={t("title")}
          className="flex h-auto w-full shrink-0 flex-row flex-nowrap items-stretch justify-start gap-5 overflow-x-auto rounded-lg bg-brand-secondary/40 p-3 md:w-60 md:flex-col md:self-start md:overflow-visible"
        >
          {GROUPS.map((g) => (
            <div
              key={g.id}
              className="flex shrink-0 flex-row gap-2 md:w-full md:flex-col"
            >
              <button
                type="button"
                aria-expanded={!folded[g.id] || g.tabs.includes(tab as never)}
                disabled={g.tabs.includes(tab as never)}
                onClick={() =>
                  setFolded((cur) => ({ ...cur, [g.id]: !cur[g.id] }))
                }
                className="hidden cursor-pointer items-center justify-between rounded-md px-3 pt-1 pb-0.5 text-xs font-bold text-foreground/80 transition-colors hover:text-foreground disabled:cursor-default md:flex"
              >
                {t(`groups.${g.id}`)}
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "size-3.5 transition-transform duration-(--duration-fast)",
                    folded[g.id] &&
                      !g.tabs.includes(tab as never) &&
                      "-rotate-90",
                  )}
                />
              </button>
              {!(folded[g.id] && !g.tabs.includes(tab as never)) && (
                <TabsList
                  aria-label={t(`groups.${g.id}`)}
                  className="h-auto w-auto flex-row items-stretch justify-start gap-2 rounded-lg bg-transparent p-0 group-data-vertical/tabs:flex-row md:w-full md:group-data-vertical/tabs:flex-col dark:bg-muted/40"
                >
                  {g.tabs.map((id) => {
                    const Icon = TAB_ICON[id];
                    return (
                      <TabsTrigger
                        key={id}
                        value={id}
                        className="group/tab relative h-auto min-h-9 w-auto shrink-0 cursor-pointer justify-start gap-2.5 bg-transparent px-3 py-1.5 text-sm transition-colors duration-(--duration-fast) hover:bg-brand-primary/10 hover:text-foreground data-active:bg-transparent data-active:text-brand-primary-foreground data-active:shadow-none md:w-full dark:data-active:bg-transparent dark:data-active:text-brand-primary-foreground"
                      >
                        {tab === id && (
                          <motion.span
                            layoutId="bank-settings-tab"
                            className="absolute inset-0 rounded-md bg-brand-primary shadow-sm"
                            transition={
                              reduceMotion
                                ? { duration: 0 }
                                : {
                                    type: "spring",
                                    stiffness: 500,
                                    damping: 38,
                                  }
                            }
                            aria-hidden
                          />
                        )}
                        <Icon
                          className="relative size-4 shrink-0 transition-transform duration-(--duration-fast) group-hover/tab:scale-110"
                          aria-hidden
                        />
                        <span className="relative truncate">
                          {t(`tabs.${id}`)}
                        </span>
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
              )}
            </div>
          ))}
        </nav>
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
          <TabsContent value="grades" className={PANEL}>
            <GradeColourSettings />
          </TabsContent>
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
  const tLimit = useTranslations("qbank.settings");
  const cap = useAtLimit("qbank.max_custom_labels", scope === "owner");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [formRef, fieldErrors] = useServerFieldErrors<HTMLElement>();
  const a: Api = api ?? {
    listLabels: () => listLabels(true),
    createLabel,
    updateLabel,
    deleteLabel,
  };
  const key = [...qbankKeys.labels(user.id), scope] as const;
  const labels = useQuery({
    queryKey: key,
    queryFn: () => a.listLabels(),
    staleTime: 5 * 60_000,
  });
  const refresh = () => {
    void invalidateQuestionBankCaches(cache, user.id, "metadata");
  };

  const [name, setName] = useState("");
  const [color, setColor] = useState<string>("gray");
  const [editing, setEditing] = useState<LabelModel | null>(null);
  const [deleting, setDeleting] = useState<LabelModel[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const create = useMutation({
    mutationFn: () => {
      fieldErrors.clear();
      return a.createLabel({ name: name.trim(), color });
    },
    onSuccess: () => {
      setName("");
      refresh();
    },
    // A refused name is shown under the name box; anything else is a toast.
    onError: (e) => {
      if (!fieldErrors.capture(e, onlyFields("name")))
        gooeyToast.error(errorMessage(e));
    },
  });
  const update = useMutation({
    mutationFn: (v: {
      id: string;
      body: { name?: string; color?: string; archived?: boolean };
    }) => {
      fieldErrors.clear();
      return a.updateLabel(v.id, v.body);
    },
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
    onError: (e) => {
      if (!fieldErrors.capture(e, onlyFields("name")))
        gooeyToast.error(errorMessage(e));
    },
  });

  const remove = useMutation({
    mutationFn: async (ls: LabelModel[]) => {
      const res = await Promise.allSettled(ls.map((l) => a.deleteLabel(l.id)));
      const done: string[] = [];
      let detached = 0;
      let failure: unknown = null;
      res.forEach((r, i) => {
        if (r.status === "fulfilled") {
          done.push(ls[i].id);
          detached += r.value?.questions_detached ?? 0;
        } else failure = r.reason;
      });
      return { done, detached, failed: ls.length - done.length, failure };
    },
    onSuccess: (r) => {
      setDeleting([]);
      setSelected((cur) => {
        const next = new Set(cur);
        r.done.forEach((id) => next.delete(id));
        return next;
      });
      if (r.done.length === 1 && r.failed === 0)
        gooeyToast.success(t("deleted", { count: r.detached }));
      else if (r.done.length > 0)
        gooeyToast.success(
          t("deletedMany", { count: r.done.length, questions: r.detached }),
        );
      if (r.failed > 0)
        gooeyToast.error(
          r.done.length === 0 && r.failure
            ? errorMessage(r.failure)
            : t("deleteFailedSome", { count: r.failed }),
        );
      refresh();
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const createError = create.isError ? fieldErrors.errors.name : undefined;
  const editError = update.isError ? fieldErrors.errors.name : undefined;
  const rows = (labels.data ?? []).filter((l) =>
    scope === "owner" ? true : l.system,
  );
  const selectable = rows.filter((l) => !l.system || scope === "system");
  const chosen = selectable.filter((l) => selected.has(l.id));
  const allChosen =
    selectable.length > 0 && chosen.length === selectable.length;
  const toggle = (id: string, on: boolean) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const chosenUses = deleting.reduce((n, l) => n + l.usage_count, 0);
  return (
    <section
      ref={formRef}
      className="space-y-3 rounded-2xl p-4 bg-card shadow-card ring-1 ring-border/70"
      aria-labelledby="qb-labels-h"
    >
      <div>
        <h2 id="qb-labels-h" className="text-xl leading-tight font-bold">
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
            onChange={(e) => {
              setName(e.target.value);
              fieldErrors.clear("name");
            }}
            maxLength={32}
            className="w-56"
            aria-invalid={!!createError}
            aria-describedby={createError ? "qb-label-name-error" : undefined}
          />
          {createError && (
            <FieldError id="qb-label-name-error" className="text-xs">
              {createError}
            </FieldError>
          )}
        </div>
        <ColorField value={color} onChange={setColor} label={t("color")} />
        <Button
          type="submit"
          disabled={!name.trim() || create.isPending || cap.full}
          className="gap-1.5 bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
        >
          <Plus className="size-4" aria-hidden />
          {t("create")}
        </Button>
        {cap.full && (
          <p role="status" className="basis-full text-xs text-muted-foreground">
            {tLimit("limitReached", { used: cap.used, limit: cap.limit })}
          </p>
        )}
      </form>

      {labels.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          {selectable.length > 0 && (
            <div className="flex min-h-10 flex-wrap items-center gap-3 rounded-lg bg-muted/40 px-3 py-1.5">
              <Checkbox
                aria-label={t("selectAll")}
                checked={
                  allChosen ? true : chosen.length > 0 ? "indeterminate" : false
                }
                onCheckedChange={(on) =>
                  setSelected(
                    on === true
                      ? new Set(selectable.map((l) => l.id))
                      : new Set(),
                  )
                }
              />
              <span
                role="status"
                className="text-sm text-muted-foreground tabular-nums"
              >
                {chosen.length > 0
                  ? t("selected", { count: chosen.length })
                  : t("selectAll")}
              </span>
              {chosen.length > 0 && (
                <div className="ml-auto flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="cursor-pointer"
                    onClick={() => setSelected(new Set())}
                  >
                    {t("clearSelection")}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    className="cursor-pointer gap-1 bg-tone-rose text-background shadow-none hover:bg-tone-rose/90"
                    onClick={() => setDeleting(chosen)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                    {t("deleteSelected", { count: chosen.length })}
                  </Button>
                </div>
              )}
            </div>
          )}
          <ul className="divide-y rounded-lg border">
            {rows.map((l) => (
              <li
                key={l.id}
                className={cn(
                  "flex flex-wrap items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50 sm:grid sm:grid-cols-[1rem_minmax(0,1fr)_7rem_13rem]",
                  l.archived_at && "opacity-60",
                  selected.has(l.id) && "bg-brand-primary/5",
                )}
              >
                {selectable.includes(l) ? (
                  <Checkbox
                    aria-label={t("selectOne", { name: l.name })}
                    checked={selected.has(l.id)}
                    onCheckedChange={(on) => toggle(l.id, on === true)}
                  />
                ) : (
                  <span className="size-4 shrink-0" aria-hidden />
                )}
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <LabelChip name={l.name} color={l.color} />
                  {l.system && scope === "owner" && (
                    <Badge variant="outline">{t("system")}</Badge>
                  )}
                  {l.archived_at && (
                    <Badge variant="outline">{t("archived")}</Badge>
                  )}
                </div>
                <span className="text-xs text-muted-foreground tabular-nums sm:text-right">
                  {t("usage", { count: l.usage_count })}
                </span>
                <div className="ml-auto flex w-full justify-end gap-1 sm:w-auto">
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
                        className="cursor-pointer gap-1 text-tone-rose hover:bg-tone-rose-soft hover:text-tone-rose"
                        onClick={() => setDeleting([l])}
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
        </>
      )}

      <EditLabelDialog
        label={editing}
        onClose={() => setEditing(null)}
        onSave={(body) => editing && update.mutate({ id: editing.id, body })}
        busy={update.isPending}
        error={editError}
        onEdit={() => fieldErrors.clear("name")}
      />
      <Dialog
        open={deleting.length > 0}
        onOpenChange={(o) => !o && !remove.isPending && setDeleting([])}
      >
        <DialogContent closeClassName="rounded-full bg-tone-rose-soft text-tone-rose hover:bg-tone-rose hover:text-background">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-tone-rose">
              <Trash2 className="size-5" aria-hidden />
              {deleting.length > 1
                ? t("deleteManyTitle", { count: deleting.length })
                : t("deleteTitle", { name: deleting[0]?.name ?? "" })}
            </DialogTitle>
            <DialogDescription>
              {deleting.length > 1
                ? t("deleteManyBody", { count: chosenUses })
                : t("deleteBody", { count: chosenUses })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleting([])}
              disabled={remove.isPending}
            >
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              className="gap-1.5 bg-tone-rose text-background shadow-none hover:bg-tone-rose/90"
              disabled={remove.isPending}
              onClick={() => remove.mutate(deleting)}
            >
              <Trash2 className="size-4" aria-hidden />
              {deleting.length > 1
                ? t("deleteManyConfirm", { count: deleting.length })
                : t("deleteConfirm")}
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
  error,
  onEdit,
}: {
  label: LabelModel | null;
  onClose: () => void;
  onSave: (b: { name?: string; color?: string }) => void;
  busy: boolean;
  error?: string;
  onEdit: () => void;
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
            error={error}
            onEdit={onEdit}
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
  error,
  onEdit,
  title,
}: {
  label: LabelModel;
  onClose: () => void;
  onSave: (b: { name?: string; color?: string }) => void;
  busy: boolean;
  error?: string;
  onEdit: () => void;
  title: string;
}) {
  const t = useTranslations("qbank.settings.labels");
  const nameRef = useRef<HTMLInputElement>(null);
  // The dialog is outside the page's form, so it brings its own field into focus.
  useEffect(() => {
    if (error) nameRef.current?.focus();
  }, [error]);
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
            ref={nameRef}
            value={name}
            maxLength={32}
            aria-invalid={!!error}
            aria-describedby={error ? "qb-label-edit-error" : undefined}
            onChange={(e) => {
              setName(e.target.value);
              onEdit();
            }}
          />
          {error && (
            <FieldError id="qb-label-edit-error" className="text-xs">
              {error}
            </FieldError>
          )}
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

// A field holds one value of one simple type. Choice lists are still understood on fields created earlier.
const FIELD_TYPES = ["text", "number", "date", "boolean", "url"] as const;

export function FieldsManager({
  scope,
  api,
}: {
  scope: "owner" | "system";
  api?: FieldApi;
}) {
  const t = useTranslations("qbank.settings.fields");
  const tLimit = useTranslations("qbank.settings");
  const cap = useAtLimit("qbank.max_custom_fields", scope === "owner");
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
    staleTime: 5 * 60_000,
  });
  const refresh = () => {
    // Every question shows the field and values change on edit or delete, so open questions and lists reload too.
    void invalidateQuestionBankCaches(cache, user.id, "metadata");
  };

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FieldDefinition | null>(null);
  const [deleting, setDeleting] = useState<FieldDefinition | null>(null);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [type, setType] = useState<(typeof FIELD_TYPES)[number]>("text");
  const [required, setRequired] = useState(false);

  const create = useMutation({
    mutationFn: () =>
      a.create({
        key: key.trim(),
        name: name.trim(),
        type,
        required,
      }),
    onSuccess: () => {
      setOpen(false);
      setName("");
      setKey("");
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
      className="space-y-3 rounded-2xl p-4 bg-card shadow-card ring-1 ring-border/70"
      aria-labelledby="qb-fields-h"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="qb-fields-h" className="text-xl leading-tight font-bold">
            {t("title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        {cap.full && (
          <p role="status" className="text-xs text-muted-foreground">
            {tLimit("limitReached", { used: cap.used, limit: cap.limit })}
          </p>
        )}
        <Button
          size="sm"
          className="gap-1.5"
          disabled={cap.full}
          onClick={() => setOpen(true)}
        >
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
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{f.name}</span>
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                    {f.key}
                  </code>
                  <Badge variant="outline">{tType(f.type)}</Badge>
                  {f.required && (
                    <Badge className="border-0 bg-tone-sun-soft text-tone-sun">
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
                    className="cursor-pointer gap-1.5 border-transparent bg-brand-secondary font-semibold text-brand-secondary-foreground hover:bg-brand-primary hover:text-brand-primary-foreground "
                    onClick={() => setEditing(f)}
                  >
                    <Pencil className="size-3.5" aria-hidden />
                    {t("edit")}
                  </Button>
                  {a.remove && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="cursor-pointer gap-1.5 border-tone-rose/25 bg-tone-rose-soft font-semibold text-tone-rose hover:bg-tone-rose hover:text-background"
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
        <DialogContent className="sm:max-w-md">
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
        <DialogContent closeClassName="rounded-full bg-tone-rose-soft text-tone-rose hover:bg-tone-rose hover:text-background">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-tone-rose">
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
              variant="destructive"
              className="gap-1.5 bg-tone-rose text-background shadow-none hover:bg-tone-rose/90"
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
      <DialogContent closeClassName="rounded-full bg-tone-rose-soft text-tone-rose hover:bg-tone-rose hover:text-background">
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
                    className="cursor-pointer text-tone-rose hover:bg-tone-rose-soft"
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
              className="cursor-pointer gap-1.5 border-transparent bg-brand-secondary font-semibold text-brand-secondary-foreground hover:bg-brand-primary hover:text-brand-primary-foreground "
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
