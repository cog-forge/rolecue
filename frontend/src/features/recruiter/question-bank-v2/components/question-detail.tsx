"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import {
  CopyPlus,
  Trash2,
  ArchiveRestore,
  CircleHelp,
  Copy,
  Ellipsis,
  ExternalLink,
  Flag,
  ListChecks,
  MessageCircleQuestionMark,
  MessageSquareText,
  Plus,
  StickyNote,
  Tag,
  X,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState } from "@/components/ui/error-state";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { TopicPicker } from "@/features/recruiter/reusable-bank/components/topic-picker";
import {
  listReusableBankTopics,
  reusableBankKeys,
} from "@/features/recruiter/reusable-bank/api/reusable-bank";
import { listActiveRubrics, rubricKeys } from "@/features/rubrics/api/rubrics";
import { ScoringSection } from "./scoring-section";
import { FieldError } from "@/components/ui/field";
import { useServerFieldErrors } from "@/lib/forms/use-server-field-errors";
import { onlyFields } from "@/lib/forms/server-field-errors";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { routes } from "@/config/routes";
import { cn } from "@/lib/utils";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import { getQuestion, listCustomFields, qbankKeys } from "../api/qbank2";
import type { FieldDefinition, WorkItem } from "../api/types";
import { FieldConflictError, saveFields } from "../utils/save";
import { useBankOptions } from "../hooks/use-bank-options";
import { dotStyle } from "../utils/colors";
import { OptionChip } from "./option-chip";
import { DeleteQuestionDialog } from "./delete-dialog";
import { HistoryTabs } from "./history-tabs";
import { PerformanceCard } from "./performance-card";
import { LabelChip } from "./label-chip";
import { LabelPicker } from "./label-picker";
import { RestoreConflictDialog } from "./restore-conflict-dialog";
import { useRestore } from "./use-restore";

const NONE = "__none__";
const wordCount = (v: string) => (v.trim() ? v.trim().split(/\s+/).length : 0);

type Props = {
  questionRef: string;
  mode: "page" | "peek";
  onClose?: () => void;
  /** The page's header, which holds this question's actions once it has loaded. */
  header?: (actions: ReactNode) => ReactNode;
};

// One work item: used by the full page and the side peek, so both edit through the same contract.
// Fields this page shows with their own message, by their API name.
const detailFields = new Set([
  "content",
  "expected_answer",
  "clarification",
  "private_notes",
]);

export function QuestionDetail({ questionRef, mode, onClose, header }: Props) {
  const t = useTranslations("qbank.detail");
  const user = useSessionUser();
  const query = useQuery({
    queryKey: qbankKeys.detail(user.id, questionRef),
    queryFn: ({ signal }) => getQuestion(questionRef, signal),
  });
  const errorMessage = useApiErrorMessage();

  if (query.isLoading) {
    return (
      <>
        {header?.(null)}
        <div className="space-y-4" aria-busy>
          {!header && <Skeleton className="h-8 w-1/3" />}
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
      </>
    );
  }
  if (query.isError || !query.data) {
    return (
      <>
        {header?.(null)}
        <ErrorState
          title={t("loadFailed")}
          description={errorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      </>
    );
  }
  return (
    <DetailBody
      item={query.data}
      mode={mode}
      onClose={onClose}
      header={header}
    />
  );
}

function DetailBody({
  item,
  mode,
  onClose,
  header = (actions) => (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {actions}
    </div>
  ),
}: {
  item: WorkItem;
  mode: "page" | "peek";
  onClose?: () => void;
  header?: Props["header"];
}) {
  const t = useTranslations("qbank.detail");
  const tDel = useTranslations("qbank.delete");
  const bank = useBankOptions();
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [formRef, fieldErrors] = useServerFieldErrors<HTMLDivElement>();
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "calendarDayTime");
  const archived = item.status === "archived";

  const [deleteOpen, setDeleteOpen] = useState(false);
  const router = useRouter();
  const duplicateHref = `${routes.recruiter.questionBankNew}?from=${encodeURIComponent(item.key)}`;
  const restore = useRestore(item);

  const rubrics = useQuery({
    queryKey: rubricKeys.active(user.id),
    queryFn: ({ signal }) => listActiveRubrics(signal),
    staleTime: 5 * 60_000,
  });
  const topics = useQuery({
    queryKey: reusableBankKeys.topics(user.id),
    queryFn: ({ signal }) => listReusableBankTopics(signal),
    staleTime: 5 * 60_000,
  });
  const customFields = useQuery({
    queryKey: qbankKeys.customFields(user.id),
    queryFn: () => listCustomFields(),
    staleTime: 5 * 60_000,
  });

  const [conflict, setConflict] = useState<FieldConflictError | null>(null);

  const mutation = useMutation({
    mutationFn: (fields: Parameters<typeof saveFields>[1]) => {
      fieldErrors.clear();
      return saveFields(item, fields);
    },
    onSuccess: (updated) => {
      cache.setQueryData(qbankKeys.detail(user.id, item.id), updated);
      cache.setQueryData(qbankKeys.detail(user.id, item.key), updated);
      void invalidateQuestionBankCaches(cache, user.id, "items", {
        questionId: item.id,
      });
    },
    onError: (e) => {
      if (e instanceof FieldConflictError) {
        setConflict(e);
        return;
      }
      // Fields shown as their own block take the message; anything else goes in the toast, which names it.
      if (fieldErrors.capture(e, onlyFields(...detailFields))) return;
      gooeyToast.error(errorMessage(e));
    },
  });
  const save = (fields: Parameters<typeof saveFields>[1]) =>
    mutation.mutate(fields);

  const rubricName =
    rubrics.data?.find((r) => r.id === item.rubric_id)?.name ??
    item.rubric_name;

  const peek = mode === "peek";
  return (
    <div
      ref={formRef}
      className={cn(peek ? "flex h-full min-h-0 flex-col" : "space-y-4")}
    >
      {peek ? (
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/30 py-3 pr-14 pl-6">
          <span className="rounded-md bg-brand-primary/15 px-2 py-0.5 font-mono text-sm font-semibold text-brand-primary-ink ">
            {item.key}
          </span>
          {archived && (
            <OptionChip
              name={bank.label("status", "archived")}
              color={bank.color("status", "archived")}
              className="px-2.5 py-1 text-xs font-semibold"
            />
          )}
          {item.needs_attention && (
            <Badge variant="destructive">{t("needsAttention")}</Badge>
          )}
          <div className="ml-auto flex items-center gap-1">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="cursor-pointer gap-1.5"
            >
              <Link
                href={`/recruiter/question-bank/${item.key}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="size-4" aria-hidden />
                {t("openFull")}
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("copyLink")}
              onClick={() => {
                void navigator.clipboard?.writeText(
                  `${window.location.origin}/recruiter/question-bank/${item.key}`,
                );
                gooeyToast.success(t("linkCopied"));
              }}
            >
              <Copy className="size-4" />
            </Button>
            {archived ? (
              <Button
                size="sm"
                className="cursor-pointer gap-1.5 bg-tone-mint text-background hover:bg-tone-mint/90"
                onClick={() => restore.run()}
                disabled={restore.pending}
              >
                <ArchiveRestore className="size-4" aria-hidden />
                {t("restore")}
              </Button>
            ) : (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="cursor-pointer gap-1.5"
              >
                <Link href={duplicateHref}>
                  <CopyPlus className="size-4" aria-hidden />
                  {tDel("duplicate")}
                </Link>
              </Button>
            )}
            <Button
              variant="destructive"
              size="sm"
              className="cursor-pointer gap-1.5 font-semibold"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="size-4" aria-hidden />
              {tDel("action")}
            </Button>
          </div>
          <h1 className="mt-1 line-clamp-2 basis-full text-lg leading-tight font-extrabold text-balance">
            {item.content}
          </h1>
        </header>
      ) : (
        header(
          <>
            {archived && (
              <OptionChip
                name={bank.label("status", "archived")}
                color={bank.color("status", "archived")}
                className="px-2.5 py-1 text-xs font-semibold"
              />
            )}
            {item.needs_attention && (
              <Badge variant="destructive">{t("needsAttention")}</Badge>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="cursor-pointer"
                  aria-label={t("actions")}
                >
                  <Ellipsis className="size-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {archived ? (
                  <DropdownMenuItem
                    className="cursor-pointer"
                    disabled={restore.pending}
                    onSelect={() => restore.run()}
                  >
                    <ArchiveRestore className="size-4" aria-hidden />
                    {t("restore")}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    className="cursor-pointer"
                    onSelect={() => router.push(duplicateHref)}
                  >
                    <CopyPlus className="size-4" aria-hidden />
                    {tDel("duplicate")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  variant="destructive"
                  className="cursor-pointer"
                  onSelect={() => setDeleteOpen(true)}
                >
                  <Trash2 className="size-4" aria-hidden />
                  {tDel("action")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>,
        )
      )}

      <div
        className={cn(
          peek
            ? "min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5"
            : "space-y-6",
        )}
      >
        {archived && (
          <div role="status" className="rounded-xl bg-muted p-3 text-sm">
            <p className="font-medium">{t("archivedTitle")}</p>
            <p className="text-muted-foreground">
              {item.archive_reason
                ? t("archivedAs", {
                    reason: bank.label("archive_reason", item.archive_reason),
                  })
                : t("archivedBody")}
              {item.archive_note ? ` — ${item.archive_note}` : ""}
            </p>
          </div>
        )}

        {conflict && (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-tone-sun/25 bg-tone-sun-soft p-3 text-sm"
          >
            <p className="font-medium">{t("conflictTitle")}</p>
            <p className="text-muted-foreground">
              {t("conflictBody", { fields: conflict.fields.join(", ") })}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  cache.setQueryData(
                    qbankKeys.detail(user.id, item.id),
                    conflict.latest,
                  );
                  cache.setQueryData(
                    qbankKeys.detail(user.id, item.key),
                    conflict.latest,
                  );
                  setConflict(null);
                }}
              >
                {t("useTheirs")}
              </Button>
            </div>
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="min-w-0 space-y-4">
            <TextBlock
              icon={CircleHelp}
              tone="violet"
              label={t("summary")}
              value={item.content}
              rows={3}
              max={1000}
              disabled={archived}
              required
              error={fieldErrors.errors.content}
              onSave={(v) => save({ content: v })}
              large
            />
            <TextBlock
              icon={MessageSquareText}
              tone="emerald"
              label={t("referenceAnswer")}
              hint={t("referenceHint")}
              value={item.expected_answer ?? ""}
              rows={4}
              disabled={archived}
              error={fieldErrors.errors.expected_answer}
              onSave={(v) =>
                save({ expected_answer: v.trim() === "" ? null : v })
              }
            />
            <TextBlock
              icon={MessageCircleQuestionMark}
              tone="sky"
              label={t("clarification")}
              hint={t("clarificationHint")}
              value={item.clarification ?? ""}
              rows={3}
              max={600}
              disabled={archived}
              error={fieldErrors.errors.clarification}
              onSave={(v) =>
                save({ clarification: v.trim() === "" ? null : v })
              }
            />
            <ScoringSection
              item={item}
              disabled={archived}
              onAssign={(id) => save({ rubric_id: id })}
            />
            <ListBlock
              icon={ListChecks}
              tone="sky"
              label={t("probes")}
              hint={t("probesHint")}
              items={item.follow_up_probes}
              disabled={archived}
              onSave={(v) => save({ follow_up_probes: v })}
            />
            <ListBlock
              icon={Flag}
              tone="rose"
              label={t("redFlags")}
              hint={t("redFlagsHint")}
              items={item.red_flags}
              disabled={archived}
              onSave={(v) => save({ red_flags: v })}
            />
            <TextBlock
              icon={StickyNote}
              tone="amber"
              label={t("privateNotes")}
              hint={t("privateNotesHint")}
              value={item.private_notes ?? ""}
              rows={3}
              max={2000}
              disabled={archived}
              error={fieldErrors.errors.private_notes}
              onSave={(v) =>
                save({ private_notes: v.trim() === "" ? null : v })
              }
            />
            <PerformanceCard item={item} />
            <HistoryTabs item={item} />
          </div>

          <aside
            className="h-fit space-y-4 rounded-2xl bg-card p-5 text-sm shadow-card ring-1 ring-border/70 lg:sticky lg:top-header-6"
            aria-label={t("details")}
          >
            <h2 className="text-xl leading-tight font-bold">{t("details")}</h2>

            <Row label={t("labels")}>
              <div className="flex flex-wrap items-center gap-1.5">
                {item.labels.map((l) => (
                  <LabelChip
                    key={l.id}
                    name={l.name}
                    color={l.color}
                    onRemove={
                      archived
                        ? undefined
                        : () =>
                            save({
                              label_ids: item.labels
                                .filter((x) => x.id !== l.id)
                                .map((x) => x.id),
                            })
                    }
                  />
                ))}
                <LabelPicker
                  value={item.labels}
                  onChange={(ids) => save({ label_ids: ids })}
                  disabled={archived}
                >
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 min-w-8 gap-1 px-2 text-xs"
                    aria-label={t("addLabel")}
                    disabled={archived}
                  >
                    <Tag className="size-3.5" aria-hidden />
                    {item.labels.length === 0 ? (
                      t("addLabel")
                    ) : (
                      <Plus className="size-3.5" aria-hidden />
                    )}
                  </Button>
                </LabelPicker>
              </div>
            </Row>

            <Row label={t("topic")}>
              <TopicPicker
                topics={topics.data ?? []}
                mode="id"
                value={item.topic_id}
                onChange={(id) => save({ topic_id: id })}
                placeholder={t("none")}
                disabled={archived}
                compact
              />
            </Row>

            <Row label={t("level")}>
              <SimpleSelect
                label={t("level")}
                value={item.level_id}
                disabled={archived}
                options={bank.pickable("seniority", item.level_id).map((o) => ({
                  id: o.key,
                  label: bank.nameOf(o),
                  color: o.color,
                }))}
                none={t("none")}
                onChange={(v) => save({ level_id: v })}
              />
            </Row>
            <Row label={t("difficulty")}>
              <SimpleSelect
                label={t("difficulty")}
                value={item.difficulty}
                disabled={archived}
                options={bank
                  .pickable("difficulty", item.difficulty)
                  .map((o) => ({
                    id: o.key,
                    label: bank.nameOf(o),
                    color: o.color,
                  }))}
                none={t("none")}
                onChange={(v) => save({ difficulty: v })}
              />
            </Row>
            <Row label={t("type")}>
              <SimpleSelect
                label={t("type")}
                value={item.question_type}
                disabled={archived}
                options={bank
                  .pickable("question_type", item.question_type)
                  .map((o) => ({
                    id: o.key,
                    label: bank.nameOf(o),
                    color: o.color,
                  }))}
                none={t("none")}
                onChange={(v) => save({ question_type: v })}
              />
            </Row>
            <Row label={t("scoringGuide")}>
              <SimpleSelect
                label={t("scoringGuide")}
                value={item.rubric_needs_update ? null : item.rubric_id}
                disabled={archived}
                options={(rubrics.data ?? []).map((r) => ({
                  id: r.id,
                  label: r.name,
                }))}
                none={
                  rubricName && item.rubric_needs_update
                    ? t("guideUnavailable", { name: rubricName })
                    : t("none")
                }
                onChange={(v) => save({ rubric_id: v })}
              />
            </Row>

            {(customFields.data ?? [])
              .filter((d) => !d.archived_at)
              .map((def) => (
                <Row key={def.id} label={def.name}>
                  <CustomFieldEditor
                    def={def}
                    value={item.custom_fields[def.key]}
                    disabled={archived}
                    onSave={(v) => save({ custom_fields: { [def.key]: v } })}
                  />
                </Row>
              ))}

            <dl className="space-y-1 border-t pt-3 text-xs text-muted-foreground">
              <div className="flex justify-between gap-2">
                <dt>{t("created")}</dt>
                <dd>{dateTime(item.created_at)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>{t("updated")}</dt>
                <dd>{dateTime(item.updated_at)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>{t("key")}</dt>
                <dd className="font-mono">{item.key}</dd>
              </div>
            </dl>
          </aside>
        </div>
      </div>

      <DeleteQuestionDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        items={[item]}
        onDone={() => {
          if (mode === "peek") onClose?.();
          else router.replace(routes.recruiter.questionBank);
        }}
      />
      <RestoreConflictDialog
        state={restore.conflict}
        onClose={restore.clearConflict}
        item={item}
      />
    </div>
  );
}

const TONE: Record<string, { chip: string; ring: string }> = {
  violet: {
    chip: "bg-brand-primary/15 text-brand-primary-ink ",
    ring: "border-brand-primary/30",
  },
  emerald: {
    chip: "bg-tone-mint-soft text-tone-mint",
    ring: "border-tone-mint/25",
  },
  sky: {
    chip: "bg-tone-sky-soft text-tone-sky",
    ring: "border-tone-sky/25",
  },
  rose: {
    chip: "bg-tone-rose-soft text-tone-rose",
    ring: "border-tone-rose/25",
  },
  amber: {
    chip: "bg-tone-sun-soft text-tone-sun",
    ring: "border-tone-sun/25",
  },
};

// One labelled section of the question: a coloured icon, a clear title and its own card, so each part is easy to tell apart.
function Panel({
  icon: Icon,
  tone,
  title,
  right,
  hint,
  children,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONE;
  title: string;
  right?: ReactNode;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "space-y-3 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4",
        TONE[tone].ring,
      )}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg",
            TONE[tone].chip,
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        <h2 className="text-xl leading-tight font-bold">{title}</h2>
        <div className="ml-auto text-xs text-muted-foreground tabular-nums">
          {right}
        </div>
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function SimpleSelect({
  label,
  value,
  options,
  none,
  disabled,
  onChange,
}: {
  label: string;
  value: string | null;
  options: { id: string; label: string; color?: string }[];
  none: string;
  disabled?: boolean;
  onChange: (v: string | null) => void;
}) {
  return (
    <Select
      value={value ?? NONE}
      onValueChange={(v) => onChange(v === NONE ? null : v)}
      disabled={disabled}
    >
      <SelectTrigger className="h-8 w-full cursor-pointer" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{none}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            <span className="flex items-center gap-2">
              {o.color && (
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={dotStyle(o.color)}
                  aria-hidden
                />
              )}
              {o.label}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function TextBlock({
  icon,
  tone,
  label,
  hint,
  value,
  rows,
  max,
  disabled,
  required,
  large,
  error,
  onSave,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONE;
  label: string;
  hint?: string;
  value: string;
  rows: number;
  /** Character limit; none when left out (the reference answer has no limit). */
  max?: number;
  disabled?: boolean;
  required?: boolean;
  large?: boolean;
  /** A message the API gave for this field after a save. */
  error?: string;
  onSave: (v: string) => void;
}) {
  const t = useTranslations("qbank.detail");
  const errorId = `${useId()}-error`;
  const [draft, setDraft] = useState(value);
  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    setDraft(value);
  }
  const dirty = draft !== value;
  const words = wordCount(draft);
  const empty = required && draft.trim() === "";
  return (
    <Panel
      icon={icon}
      tone={tone}
      title={label}
      hint={hint}
      right={
        <span>
          {max != null
            ? `${Array.from(draft).length}/${max}`
            : t("words", { n: words })}
        </span>
      }
    >
      <Textarea
        value={draft}
        rows={rows}
        maxLength={max}
        disabled={disabled}
        aria-label={label}
        aria-invalid={!!empty || !!error}
        aria-describedby={error ? errorId : undefined}
        className={cn(large && "text-base")}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && dirty && !empty)
            onSave(draft);
          if (e.key === "Escape") setDraft(value);
        }}
      />
      {error && (
        <FieldError id={errorId} className="text-xs">
          {error}
        </FieldError>
      )}
      {dirty && !disabled && (
        <div className="flex gap-2">
          <Button
            size="sm"
            className="bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
            disabled={!!empty}
            onClick={() => onSave(draft)}
          >
            {t("save")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDraft(value)}>
            {t("cancel")}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function ListBlock({
  icon,
  tone,
  label,
  hint,
  items,
  disabled,
  onSave,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONE;
  label: string;
  hint: string;
  items: string[];
  disabled?: boolean;
  onSave: (v: string[]) => void;
}) {
  const t = useTranslations("qbank.detail");
  const [draft, setDraft] = useState("");
  return (
    <Panel
      icon={icon}
      tone={tone}
      title={label}
      hint={hint}
      right={`${items.length}/5`}
    >
      <ul className="space-y-1">
        {items.map((it, i) => (
          <li
            key={`${i}-${it}`}
            className="flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-sm"
          >
            <span className="flex-1">{it}</span>
            {!disabled && (
              <button
                type="button"
                aria-label={t("remove")}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                onClick={() => onSave(items.filter((_, j) => j !== i))}
              >
                <X className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {!disabled && items.length < 5 && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = draft.trim();
            if (!v) return;
            onSave([...items, v]);
            setDraft("");
          }}
        >
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={200}
            placeholder={t("addItem")}
            aria-label={label}
          />
          <Button
            type="submit"
            className="bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
            disabled={!draft.trim()}
          >
            {t("add")}
          </Button>
        </form>
      )}
    </Panel>
  );
}

export function CustomFieldEditor({
  def,
  value,
  disabled,
  onSave,
}: {
  def: FieldDefinition;
  value: unknown;
  disabled?: boolean;
  onSave: (v: unknown) => void;
}) {
  const t = useTranslations("qbank.detail");
  const str =
    typeof value === "string" ? value : value == null ? "" : String(value);
  const [draft, setDraft] = useState(str);
  const [prevStr, setPrevStr] = useState(str);
  if (prevStr !== str) {
    setPrevStr(str);
    setDraft(str);
  }
  const options = useMemo(() => def.options ?? [], [def.options]);

  if (def.type === "select") {
    return (
      <SimpleSelect
        label={def.name}
        value={(value as string) ?? null}
        disabled={disabled}
        options={options.map((o) => ({ id: o.id, label: o.label }))}
        none={t("none")}
        onChange={(v) => onSave(v)}
      />
    );
  }
  if (def.type === "multi_select") {
    const current = Array.isArray(value) ? (value as string[]) : [];
    return (
      <div className="flex flex-wrap gap-1">
        {options.map((o) => {
          const on = current.includes(o.id);
          return (
            <Button
              key={o.id}
              type="button"
              size="sm"
              variant={on ? "secondary" : "outline"}
              className="h-6 px-2 text-xs"
              aria-pressed={on}
              disabled={disabled}
              onClick={() =>
                onSave(
                  on ? current.filter((c) => c !== o.id) : [...current, o.id],
                )
              }
            >
              {o.label}
            </Button>
          );
        })}
      </div>
    );
  }
  if (def.type === "boolean") {
    return (
      <Button
        type="button"
        size="sm"
        variant={value === true ? "secondary" : "outline"}
        disabled={disabled}
        aria-pressed={value === true}
        onClick={() => onSave(value === true ? false : true)}
      >
        {value === true ? t("yes") : t("no")}
      </Button>
    );
  }
  const type =
    def.type === "number"
      ? "number"
      : def.type === "date"
        ? "date"
        : def.type === "url"
          ? "url"
          : "text";
  const commit = () => {
    if (draft === str) return;
    if (draft.trim() === "") return onSave(null);
    onSave(def.type === "number" ? Number(draft) : draft.trim());
  };
  return (
    <Input
      type={type}
      value={draft}
      disabled={disabled}
      aria-label={def.name}
      className="h-8"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
    />
  );
}
