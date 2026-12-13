"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import {
  Archive,
  ArchiveRestore,
  CircleHelp,
  Copy,
  ExternalLink,
  Flag,
  ListChecks,
  MessageSquareText,
  Plus,
  StickyNote,
  Tag,
  X,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import { getQuestion, listCustomFields, qbankKeys } from "../api/qbank2";
import type { FieldDefinition, WorkItem } from "../api/types";
import { FieldConflictError, saveFields } from "../utils/save";
import { useBankOptions } from "../hooks/use-bank-options";
import { dotStyle } from "../utils/colors";
import { OptionChip } from "./option-chip";
import { ArchiveDialog } from "./archive-dialog";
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
};

// One work item: used by the full page and the side peek, so both edit through the same contract.
export function QuestionDetail({ questionRef, mode, onClose }: Props) {
  const t = useTranslations("qbank.detail");
  const user = useSessionUser();
  const query = useQuery({
    queryKey: qbankKeys.detail(user.id, questionRef),
    queryFn: ({ signal }) => getQuestion(questionRef, signal),
  });
  const errorMessage = useApiErrorMessage();

  if (query.isLoading) {
    return (
      <div className="space-y-4" aria-busy>
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (query.isError || !query.data) {
    return (
      <ErrorState
        title={t("loadFailed")}
        description={errorMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <DetailBody item={query.data} mode={mode} onClose={onClose} />;
}

function DetailBody({
  item,
  mode,
  onClose,
}: {
  item: WorkItem;
  mode: "page" | "peek";
  onClose?: () => void;
}) {
  const t = useTranslations("qbank.detail");
  const bank = useBankOptions();
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "calendarDayTime");
  const archived = item.status === "archived";

  const [archiveOpen, setArchiveOpen] = useState(false);
  const restore = useRestore(item);

  const rubrics = useQuery({
    queryKey: rubricKeys.all(user.id),
    queryFn: ({ signal }) => listActiveRubrics(signal),
  });
  const topics = useQuery({
    queryKey: reusableBankKeys.topics(user.id),
    queryFn: ({ signal }) => listReusableBankTopics(signal),
  });
  const customFields = useQuery({
    queryKey: qbankKeys.customFields(user.id),
    queryFn: () => listCustomFields(),
  });

  const [conflict, setConflict] = useState<FieldConflictError | null>(null);

  const mutation = useMutation({
    mutationFn: (fields: Parameters<typeof saveFields>[1]) =>
      saveFields(item, fields),
    onSuccess: (updated) => {
      cache.setQueryData(qbankKeys.detail(user.id, item.id), updated);
      cache.setQueryData(qbankKeys.detail(user.id, item.key), updated);
      void cache.invalidateQueries({
        queryKey: [...qbankKeys.all(user.id), "search"],
      });
      void cache.invalidateQueries({
        queryKey: qbankKeys.events(user.id, item.id),
      });
      void cache.invalidateQueries({
        queryKey: qbankKeys.versions(user.id, item.id),
      });
      void cache.invalidateQueries({
        queryKey: qbankKeys.entitlements(user.id),
      });
    },
    onError: (e) => {
      if (e instanceof FieldConflictError) {
        setConflict(e);
        return;
      }
      gooeyToast.error(errorMessage(e));
    },
  });
  const save = (fields: Parameters<typeof saveFields>[1]) =>
    mutation.mutate(fields);

  const rubricName =
    rubrics.data?.find((r) => r.id === item.rubric_id)?.name ??
    item.rubric_name;
  const statusLabel = bank.label("status", item.status);
  const customStatuses = bank.pickable("status").filter((o) => !o.system);
  const autoStatus = item.ready_for_import ? "ready" : "draft";

  const peek = mode === "peek";
  return (
    <div className={cn(peek ? "flex h-full min-h-0 flex-col" : "space-y-6")}>
      <header
        className={cn(
          "flex flex-wrap items-center gap-2",
          peek
            ? "shrink-0 border-b bg-muted/30 py-3 pr-14 pl-6"
            : "rounded-2xl border bg-card p-4 shadow-sm",
        )}
      >
        <span className="rounded-md bg-brand-primary/15 px-2 py-0.5 font-mono text-sm font-semibold text-brand-primary-ink ">
          {item.key}
        </span>
        <OptionChip
          name={statusLabel}
          color={bank.color("status", item.status)}
          className="px-2.5 py-1 text-xs font-semibold"
        />
        {item.needs_attention && (
          <Badge variant="destructive">{t("needsAttention")}</Badge>
        )}
        <div className="ml-auto flex items-center gap-1">
          {mode === "peek" && (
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
          )}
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
              className="cursor-pointer gap-1.5 bg-emerald-600 text-white hover:bg-emerald-500"
              onClick={() => restore.run()}
              disabled={restore.pending}
            >
              <ArchiveRestore className="size-4" aria-hidden />
              {t("restore")}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="cursor-pointer gap-1.5 border-amber-500/50 bg-amber-500/10 font-semibold text-amber-800 hover:bg-amber-500 hover:text-white dark:text-amber-200"
              onClick={() => setArchiveOpen(true)}
            >
              <Archive className="size-4" aria-hidden />
              {t("archive")}
            </Button>
          )}
        </div>
        <div className="mt-1 flex basis-full flex-col gap-2">
          <h1
            className={cn(
              "line-clamp-2 font-semibold text-balance",
              peek ? "text-lg" : "text-xl",
            )}
          >
            {item.content}
          </h1>
          <div className="flex flex-wrap items-center gap-1.5">
            {item.difficulty && (
              <OptionChip
                name={bank.label("difficulty", item.difficulty)}
                color={bank.color("difficulty", item.difficulty)}
                className="rounded-full px-2.5 font-semibold"
              />
            )}
            {item.question_type && (
              <OptionChip
                name={bank.label("question_type", item.question_type)}
                color={bank.color("question_type", item.question_type)}
                className="rounded-full px-2.5 font-semibold"
              />
            )}
            {rubricName && !item.rubric_needs_update && (
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                {rubricName}
              </span>
            )}
            {item.labels.map((l) => (
              <LabelChip key={l.id} name={l.name} color={l.color} />
            ))}
            {!item.difficulty &&
              !item.question_type &&
              item.labels.length === 0 && (
                <span className="text-xs text-muted-foreground">
                  {t("noClassification")}
                </span>
              )}
          </div>
        </div>
      </header>

      <div
        className={cn(
          peek
            ? "min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5"
            : "space-y-6",
        )}
      >
        {archived && (
          <div
            role="status"
            className="rounded-lg border bg-muted/50 p-3 text-sm"
          >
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
            className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/30"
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
              max={1000}
              maxWords={100}
              disabled={archived}
              onSave={(v) =>
                save({ expected_answer: v.trim() === "" ? null : v })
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
              onSave={(v) =>
                save({ private_notes: v.trim() === "" ? null : v })
              }
            />
            <PerformanceCard item={item} />
            <HistoryTabs item={item} />
          </div>

          <aside
            className="h-fit space-y-4 rounded-xl border bg-muted/40 p-4 text-sm lg:sticky lg:top-0"
            aria-label={t("details")}
          >
            <h2 className="text-base font-semibold">{t("details")}</h2>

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
                    className="h-6 gap-1 px-1.5 text-xs"
                    disabled={archived}
                  >
                    <Tag className="size-3.5" aria-hidden />
                    {item.labels.length === 0 ? (
                      t("addLabel")
                    ) : (
                      <Plus className="size-3.5" aria-label={t("addLabel")} />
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

            <Row label={t("status")}>
              {customStatuses.length > 0 || item.status_key ? (
                <SimpleSelect
                  label={t("status")}
                  value={item.status_key}
                  disabled={archived}
                  options={bank
                    .pickable("status", item.status_key)
                    .filter((o) => !o.system)
                    .map((o) => ({
                      id: o.key,
                      label: bank.nameOf(o),
                      color: o.color,
                    }))}
                  none={t("statusAuto", {
                    status: bank.label("status", autoStatus),
                  })}
                  onChange={(v) => save({ status_key: v })}
                />
              ) : (
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <OptionChip
                    name={statusLabel}
                    color={bank.color("status", item.status)}
                    className="px-2 py-0.5"
                  />
                  <Link
                    href="/recruiter/question-bank/settings?tab=status"
                    className="cursor-pointer font-medium text-brand-primary-ink underline-offset-2 hover:underline "
                  >
                    {t("addStatuses")}
                  </Link>
                </p>
              )}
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
            <Row label={t("answerTime")}>
              <AnswerTime
                value={item.answer_time_seconds}
                disabled={archived}
                onSave={(v) => save({ answer_time_seconds: v })}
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

      <ArchiveDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        items={[item]}
        onDone={() => {
          if (mode === "peek") onClose?.();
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
    chip: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    ring: "border-emerald-500/30",
  },
  sky: {
    chip: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
    ring: "border-sky-500/30",
  },
  rose: {
    chip: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
    ring: "border-rose-500/30",
  },
  amber: {
    chip: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    ring: "border-amber-500/30",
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
        "space-y-3 rounded-xl border bg-card p-4 shadow-xs",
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
        <h2 className="text-base font-semibold">{title}</h2>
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
  maxWords,
  disabled,
  required,
  large,
  onSave,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONE;
  label: string;
  hint?: string;
  value: string;
  rows: number;
  max: number;
  maxWords?: number;
  disabled?: boolean;
  required?: boolean;
  large?: boolean;
  onSave: (v: string) => void;
}) {
  const t = useTranslations("qbank.detail");
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const dirty = draft !== value;
  const words = wordCount(draft);
  const tooLong = maxWords != null && words > maxWords;
  const empty = required && draft.trim() === "";
  return (
    <Panel
      icon={icon}
      tone={tone}
      title={label}
      hint={hint}
      right={
        <span className={cn(tooLong && "font-semibold text-destructive")}>
          {maxWords != null
            ? t("words", { n: words, max: maxWords })
            : `${Array.from(draft).length}/${max}`}
        </span>
      }
    >
      <Textarea
        value={draft}
        rows={rows}
        maxLength={max}
        disabled={disabled}
        aria-label={label}
        aria-invalid={tooLong || !!empty}
        className={cn(large && "text-base")}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (
            (e.ctrlKey || e.metaKey) &&
            e.key === "Enter" &&
            dirty &&
            !tooLong &&
            !empty
          )
            onSave(draft);
          if (e.key === "Escape") setDraft(value);
        }}
      />
      {dirty && !disabled && (
        <div className="flex gap-2">
          <Button
            size="sm"
            className="bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
            disabled={tooLong || !!empty}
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

function AnswerTime({
  value,
  disabled,
  onSave,
}: {
  value: number | null;
  disabled?: boolean;
  onSave: (v: number | null) => void;
}) {
  const t = useTranslations("qbank.detail");
  const [draft, setDraft] = useState(value == null ? "" : String(value));
  useEffect(() => setDraft(value == null ? "" : String(value)), [value]);
  const commit = () => {
    const n = draft.trim() === "" ? null : Math.round(Number(draft));
    if (n === value) return;
    if (n != null && (Number.isNaN(n) || n < 30 || n > 600)) {
      gooeyToast.error(t("answerTimeRange"));
      setDraft(value == null ? "" : String(value));
      return;
    }
    onSave(n);
  };
  return (
    <div className="flex items-center gap-1.5">
      <Input
        type="number"
        min={30}
        max={600}
        value={draft}
        disabled={disabled}
        aria-label={t("answerTime")}
        className="h-8 w-24"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
      <span className="text-xs text-muted-foreground">{t("seconds")}</span>
    </div>
  );
}

function CustomFieldEditor({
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
  useEffect(() => setDraft(str), [str]);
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
