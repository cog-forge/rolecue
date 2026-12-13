"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { Archive, ArchiveRestore, Copy, ExternalLink, Plus, Tag, X } from "lucide-react";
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
import { listReusableBankTopics, reusableBankKeys } from "@/features/recruiter/reusable-bank/api/reusable-bank";
import { listActiveRubrics, rubricKeys } from "@/features/rubrics/api/rubrics";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { cn } from "@/lib/utils";
import { getFieldOptions, getQuestion, listCustomFields, qbankKeys } from "../api/qbank2";
import type { FieldDefinition, WorkItem } from "../api/types";
import { FieldConflictError, saveFields } from "../utils/save";
import { STATUS_CLASS } from "../utils/colors";
import { ArchiveDialog } from "./archive-dialog";
import { HistoryTabs } from "./history-tabs";
import { PerformanceCard } from "./performance-card";
import { LabelChip } from "./label-chip";
import { LabelPicker } from "./label-picker";
import { RestoreConflictDialog } from "./restore-conflict-dialog";
import { useRestore } from "./use-restore";

const NONE = "__none__";
const DIFFICULTIES = ["easy", "medium", "hard"] as const;
const TYPES = ["conceptual", "practical", "debugging", "problem_solving", "system_design", "behavioral"] as const;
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
    return <ErrorState title={t("loadFailed")} description={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  }
  return <DetailBody item={query.data} mode={mode} onClose={onClose} />;
}

function DetailBody({ item, mode, onClose }: { item: WorkItem; mode: "page" | "peek"; onClose?: () => void }) {
  const t = useTranslations("qbank.detail");
  const tStatus = useTranslations("qbank.status");
  const tType = useTranslations("qbank.questionType");
  const tDiff = useTranslations("qbank.difficulty");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "calendarDayTime");
  const archived = item.status === "archived";

  const [archiveOpen, setArchiveOpen] = useState(false);
  const restore = useRestore(item);

  const rubrics = useQuery({ queryKey: rubricKeys.all(user.id), queryFn: ({ signal }) => listActiveRubrics(signal) });
  const topics = useQuery({
    queryKey: reusableBankKeys.topics(user.id),
    queryFn: ({ signal }) => listReusableBankTopics(signal),
  });
  const levels = useQuery({
    queryKey: qbankKeys.options(user.id, "level", {}, ""),
    queryFn: ({ signal }) => getFieldOptions("level", {}, "", signal),
    staleTime: 300_000,
  });
  const customFields = useQuery({ queryKey: qbankKeys.customFields(user.id), queryFn: () => listCustomFields() });

  const [conflict, setConflict] = useState<FieldConflictError | null>(null);

  const mutation = useMutation({
    mutationFn: (fields: Parameters<typeof saveFields>[1]) => saveFields(item, fields),
    onSuccess: (updated) => {
      cache.setQueryData(qbankKeys.detail(user.id, item.id), updated);
      cache.setQueryData(qbankKeys.detail(user.id, item.key), updated);
      void cache.invalidateQueries({ queryKey: [...qbankKeys.all(user.id), "search"] });
      void cache.invalidateQueries({ queryKey: qbankKeys.events(user.id, item.id) });
      void cache.invalidateQueries({ queryKey: qbankKeys.versions(user.id, item.id) });
      void cache.invalidateQueries({ queryKey: qbankKeys.entitlements(user.id) });
    },
    onError: (e) => {
      if (e instanceof FieldConflictError) {
        setConflict(e);
        return;
      }
      gooeyToast.error(errorMessage(e));
    },
  });
  const save = (fields: Parameters<typeof saveFields>[1]) => mutation.mutate(fields);

  const rubricName = rubrics.data?.find((r) => r.id === item.rubric_id)?.name ?? item.rubric_name;
  const statusLabel = tStatus(item.status);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm text-muted-foreground">{item.key}</span>
        <Badge className={cn("border-0", STATUS_CLASS[item.status])}>{statusLabel}</Badge>
        {item.needs_attention && <Badge variant="destructive">{t("needsAttention")}</Badge>}
        <div className="ml-auto flex items-center gap-1">
          {mode === "peek" && (
            <Button asChild variant="ghost" size="sm" className="gap-1.5">
              <Link href={`/recruiter/question-bank/${item.key}`}>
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
              void navigator.clipboard?.writeText(`${window.location.origin}/recruiter/question-bank/${item.key}`);
              gooeyToast.success(t("linkCopied"));
            }}
          >
            <Copy className="size-4" />
          </Button>
          {archived ? (
            <Button size="sm" className="gap-1.5" onClick={() => restore.run()} disabled={restore.pending}>
              <ArchiveRestore className="size-4" aria-hidden />
              {t("restore")}
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setArchiveOpen(true)}>
              <Archive className="size-4" aria-hidden />
              {t("archive")}
            </Button>
          )}
        </div>
      </header>

      {archived && (
        <div role="status" className="rounded-lg border bg-muted/50 p-3 text-sm">
          <p className="font-medium">{t("archivedTitle")}</p>
          <p className="text-muted-foreground">
            {item.archive_reason ? t(`archiveReasons.${item.archive_reason}` as "archiveReasons.other") : t("archivedBody")}
            {item.archive_note ? ` — ${item.archive_note}` : ""}
          </p>
        </div>
      )}

      {conflict && (
        <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:bg-amber-950/30">
          <p className="font-medium">{t("conflictTitle")}</p>
          <p className="text-muted-foreground">{t("conflictBody", { fields: conflict.fields.join(", ") })}</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                cache.setQueryData(qbankKeys.detail(user.id, item.id), conflict.latest);
                cache.setQueryData(qbankKeys.detail(user.id, item.key), conflict.latest);
                setConflict(null);
              }}
            >
              {t("useTheirs")}
            </Button>
          </div>
        </div>
      )}

      <div className={cn("grid gap-6", mode === "page" ? "lg:grid-cols-[minmax(0,1fr)_320px]" : "")}>
        <div className="min-w-0 space-y-6">
          <TextBlock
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
            label={t("referenceAnswer")}
            hint={t("referenceHint")}
            value={item.expected_answer ?? ""}
            rows={4}
            max={1000}
            maxWords={100}
            disabled={archived}
            onSave={(v) => save({ expected_answer: v.trim() === "" ? null : v })}
          />
          <ListBlock
            label={t("probes")}
            hint={t("probesHint")}
            items={item.follow_up_probes}
            disabled={archived}
            onSave={(v) => save({ follow_up_probes: v })}
          />
          <ListBlock
            label={t("redFlags")}
            hint={t("redFlagsHint")}
            items={item.red_flags}
            disabled={archived}
            onSave={(v) => save({ red_flags: v })}
          />
          <TextBlock
            label={t("privateNotes")}
            hint={t("privateNotesHint")}
            value={item.private_notes ?? ""}
            rows={3}
            max={2000}
            disabled={archived}
            onSave={(v) => save({ private_notes: v.trim() === "" ? null : v })}
          />
          <PerformanceCard item={item} />
          <HistoryTabs item={item} />
        </div>

        <aside className="space-y-4 rounded-xl border bg-card p-4 text-sm" aria-label={t("details")}>
          <h2 className="text-sm font-semibold">{t("details")}</h2>

          <Row label={t("labels")}>
            <div className="flex flex-wrap items-center gap-1.5">
              {item.labels.map((l) => (
                <LabelChip
                  key={l.id}
                  name={l.name}
                  color={l.color}
                  onRemove={archived ? undefined : () => save({ label_ids: item.labels.filter((x) => x.id !== l.id).map((x) => x.id) })}
                />
              ))}
              <LabelPicker value={item.labels} onChange={(ids) => save({ label_ids: ids })} disabled={archived}>
                <Button variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-xs" disabled={archived}>
                  <Tag className="size-3.5" aria-hidden />
                  {item.labels.length === 0 ? t("addLabel") : <Plus className="size-3.5" aria-label={t("addLabel")} />}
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
              value={item.level_id}
              disabled={archived}
              options={(levels.data ?? []).map((o) => ({ id: o.id, label: o.label }))}
              none={t("none")}
              onChange={(v) => save({ level_id: v })}
            />
          </Row>
          <Row label={t("difficulty")}>
            <SimpleSelect
              value={item.difficulty}
              disabled={archived}
              options={DIFFICULTIES.map((d) => ({ id: d, label: tDiff(d) }))}
              none={t("none")}
              onChange={(v) => save({ difficulty: v })}
            />
          </Row>
          <Row label={t("type")}>
            <SimpleSelect
              value={item.question_type}
              disabled={archived}
              options={TYPES.map((d) => ({ id: d, label: tType(d) }))}
              none={t("none")}
              onChange={(v) => save({ question_type: v })}
            />
          </Row>
          <Row label={t("scoringGuide")}>
            <SimpleSelect
              value={item.rubric_needs_update ? null : item.rubric_id}
              disabled={archived}
              options={(rubrics.data ?? []).map((r) => ({ id: r.id, label: r.name }))}
              none={rubricName && item.rubric_needs_update ? t("guideUnavailable", { name: rubricName }) : t("none")}
              onChange={(v) => save({ rubric_id: v })}
            />
          </Row>
          <Row label={t("answerTime")}>
            <AnswerTime value={item.answer_time_seconds} disabled={archived} onSave={(v) => save({ answer_time_seconds: v })} />
          </Row>

          {(customFields.data ?? []).filter((d) => !d.archived_at).map((def) => (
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

      <ArchiveDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        items={[item]}
        onDone={() => {
          if (mode === "peek") onClose?.();
        }}
      />
      <RestoreConflictDialog state={restore.conflict} onClose={restore.clearConflict} item={item} />
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
      <span className="text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function SimpleSelect({
  value,
  options,
  none,
  disabled,
  onChange,
}: {
  value: string | null;
  options: { id: string; label: string }[];
  none: string;
  disabled?: boolean;
  onChange: (v: string | null) => void;
}) {
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)} disabled={disabled}>
      <SelectTrigger className="h-8 w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{none}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function TextBlock({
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
    <section className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">{label}</h2>
        <span className={cn("text-xs text-muted-foreground tabular-nums", tooLong && "text-destructive")}>
          {maxWords != null ? t("words", { n: words, max: maxWords }) : `${Array.from(draft).length}/${max}`}
        </span>
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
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
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && dirty && !tooLong && !empty) onSave(draft);
          if (e.key === "Escape") setDraft(value);
        }}
      />
      {dirty && !disabled && (
        <div className="flex gap-2">
          <Button size="sm" disabled={tooLong || !!empty} onClick={() => onSave(draft)}>
            {t("save")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDraft(value)}>
            {t("cancel")}
          </Button>
        </div>
      )}
    </section>
  );
}

function ListBlock({
  label,
  hint,
  items,
  disabled,
  onSave,
}: {
  label: string;
  hint: string;
  items: string[];
  disabled?: boolean;
  onSave: (v: string[]) => void;
}) {
  const t = useTranslations("qbank.detail");
  const [draft, setDraft] = useState("");
  return (
    <section className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">{label}</h2>
        <span className="text-xs text-muted-foreground tabular-nums">{items.length}/5</span>
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <ul className="space-y-1">
        {items.map((it, i) => (
          <li key={`${i}-${it}`} className="flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-sm">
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
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={200} placeholder={t("addItem")} aria-label={label} />
          <Button type="submit" variant="outline" disabled={!draft.trim()}>
            {t("add")}
          </Button>
        </form>
      )}
    </section>
  );
}

function AnswerTime({ value, disabled, onSave }: { value: number | null; disabled?: boolean; onSave: (v: number | null) => void }) {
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
  const str = typeof value === "string" ? value : value == null ? "" : String(value);
  const [draft, setDraft] = useState(str);
  useEffect(() => setDraft(str), [str]);
  const options = useMemo(() => def.options ?? [], [def.options]);

  if (def.type === "select") {
    return (
      <SimpleSelect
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
              onClick={() => onSave(on ? current.filter((c) => c !== o.id) : [...current, o.id])}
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
  const type = def.type === "number" ? "number" : def.type === "date" ? "date" : def.type === "url" ? "url" : "text";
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

