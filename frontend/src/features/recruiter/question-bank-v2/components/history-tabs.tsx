"use client";

import { readFieldIssues } from "@/lib/forms/server-field-errors";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { Link2, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { MotionCollapse } from "@/components/motion";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { useFormatters } from "@/lib/i18n/use-formatters";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import {
  addLink,
  getEvents,
  getLinks,
  getVersions,
  listCustomFields,
  qbankKeys,
  removeLink,
  revertVersion,
} from "../api/qbank2";
import type {
  OptionKind,
  QuestionEvent,
  QuestionVersion,
  WorkItem,
} from "../api/types";
import { useBankOptions } from "../hooks/use-bank-options";

const LINK_TYPES = [
  "variant_of",
  "follow_up_of",
  "duplicates",
  "replaces",
] as const;

// Fields whose stored value is a key of one of the account's configurable lists.
const KIND_OF_FIELD: Record<string, OptionKind> = {
  difficulty: "difficulty",
  question_type: "question_type",
  status_key: "status",
  level_id: "seniority",
};

function show(v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return v.length > 80 ? `${v.slice(0, 80)}…` : v;
  if (Array.isArray(v)) {
    if (v.length === 0) return "—";
    return v.map((item) => show(item)).join(", ");
  }
  return JSON.stringify(v);
}

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function isEmptyFieldValue(v: unknown): boolean {
  if (v == null || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

function humanizeFieldKey(key: string): string {
  const words = key.trim().split(/[_-]+/).filter(Boolean);
  if (!words.length) return key;
  return words
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export type CustomFieldDiff = {
  kind: "added" | "removed" | "changed";
  label: string;
  from: string;
  to: string;
};

export function diffCustomFields(
  oldValue: unknown,
  newValue: unknown,
  labels: Record<string, string> = {},
): CustomFieldDiff[] {
  const prev = asRecord(oldValue) ?? {};
  const next = asRecord(newValue) ?? {};
  const keys = Array.from(
    new Set([...Object.keys(prev), ...Object.keys(next)]),
  ).sort((a, b) => a.localeCompare(b));
  const diffs: CustomFieldDiff[] = [];
  for (const key of keys) {
    const a = prev[key];
    const b = next[key];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    const aEmpty = isEmptyFieldValue(a);
    const bEmpty = isEmptyFieldValue(b);
    if (aEmpty && bEmpty) continue;
    // An unticked yes/no field saved with a new question is its default, not something the recruiter did.
    if (aEmpty && b === false) continue;
    const label = labels[key] ?? humanizeFieldKey(key);
    if (aEmpty) {
      diffs.push({ kind: "added", label, from: "—", to: show(b) });
    } else if (bEmpty) {
      diffs.push({ kind: "removed", label, from: show(a), to: "—" });
    } else {
      diffs.push({ kind: "changed", label, from: show(a), to: show(b) });
    }
  }
  return diffs;
}

export function HistoryTabs({ item }: { item: WorkItem }) {
  const t = useTranslations("qbank.history");
  return (
    <SlidingTabs
      variant="pill"
      defaultValue="activity"
      className="space-y-3"
      tabs={[
        {
          value: "activity",
          label: t("activity"),
          content: <Activity item={item} />,
        },
        {
          value: "versions",
          label: t("versions"),
          content: <Versions item={item} />,
        },
        {
          value: "links",
          label: t("links"),
          content: <Links item={item} />,
        },
        {
          value: "usage",
          label: t("usage"),
          content: <Usage item={item} />,
        },
      ]}
    />
  );
}

function Activity({ item }: { item: WorkItem }) {
  const t = useTranslations("qbank.history");
  const user = useSessionUser();
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "localDateTime");
  const bank = useBankOptions();
  const events = useQuery({
    queryKey: qbankKeys.events(user.id, item.id),
    queryFn: () => getEvents(item.id),
  });
  const customFields = useQuery({
    queryKey: qbankKeys.fields(user.id),
    queryFn: () => listCustomFields(),
    staleTime: 60_000,
  });
  if (events.isLoading) return <Skeleton className="h-24 w-full" />;
  const customFieldLabels: Record<string, string> = {};
  for (const def of customFields.data ?? []) {
    customFieldLabels[def.key] = def.name;
  }
  const value = (field: string | null, v: unknown) => {
    const kind = field ? KIND_OF_FIELD[field] : undefined;
    if (kind && typeof v === "string") return bank.label(kind, v);
    if (field === "status_key" && v == null) return t("events.automatic");
    return show(v);
  };
  const fieldName = (field: string | null) =>
    field && t.has(`events.fields.${field}` as "events.fields.content")
      ? t(`events.fields.${field}` as "events.fields.content")
      : (field ?? "");
  const describe = (e: QuestionEvent) => {
    switch (e.type) {
      case "created":
        return t("events.created");
      case "archived":
        return t("events.archived");
      case "restored":
        return t("events.restored");
      case "labels_changed":
        return t("events.labels", {
          from: show(e.old_value),
          to: show(e.new_value),
        });
      default:
        if (e.field === "private_notes") return t("events.notes");
        if (e.field === "custom_fields") {
          const diffs = diffCustomFields(
            e.old_value,
            e.new_value,
            customFieldLabels,
          );
          if (!diffs.length) return t("events.customUpdated");
          return diffs
            .map((diff) => {
              if (diff.kind === "added") {
                return t("events.customAdded", {
                  label: diff.label,
                  value: diff.to,
                });
              }
              if (diff.kind === "removed") {
                return t("events.customRemoved", {
                  label: diff.label,
                  value: diff.from,
                });
              }
              return t("events.customChanged", {
                label: diff.label,
                from: diff.from,
                to: diff.to,
              });
            })
            .join("; ");
        }
        return t("events.field", {
          field: fieldName(e.field),
          from: value(e.field, e.old_value),
          to: value(e.field, e.new_value),
        });
    }
  };
  return (
    <ol className="space-y-2" aria-label={t("activity")}>
      {(events.data ?? []).map((e) => (
        <li key={e.id} className="flex gap-3 text-sm">
          <time
            className="w-36 shrink-0 text-xs text-muted-foreground"
            dateTime={e.created_at}
          >
            {dateTime(e.created_at)}
          </time>
          <span className="min-w-0 break-words">{describe(e)}</span>
        </li>
      ))}
    </ol>
  );
}

function Versions({ item }: { item: WorkItem }) {
  const t = useTranslations("qbank.history");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "localDateTime");
  const [open, setOpen] = useState<number | null>(null);
  const [reverting, setReverting] = useState<QuestionVersion | null>(null);
  const versions = useQuery({
    queryKey: qbankKeys.versions(user.id, item.id),
    queryFn: () => getVersions(item.id),
  });
  const revert = useMutation({
    mutationFn: (v: number) => revertVersion(item.id, v, item.updated_at),
    onSuccess: (updated) => {
      setReverting(null);
      cache.setQueryData(qbankKeys.detail(user.id, item.id), updated);
      cache.setQueryData(qbankKeys.detail(user.id, item.key), updated);
      void invalidateQuestionBankCaches(cache, user.id, "items", {
        questionId: item.id,
      });
      gooeyToast.success(t("reverted"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  if (versions.isLoading) return <Skeleton className="h-24 w-full" />;
  const list = versions.data ?? [];
  const latest = list[0]?.version;
  return (
    <>
      <ul className="space-y-2">
        {list.map((v, i) => {
          const prev = list[i + 1];
          const isOpen = open === v.version;
          return (
            <li key={v.version} className="rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">
                  {t("version", { n: v.version })}
                </span>
                {v.version === latest && (
                  <span className="text-xs text-muted-foreground">
                    {t("current")}
                  </span>
                )}
                <span className="text-xs text-muted-foreground">
                  {dateTime(v.created_at)}
                </span>
                <div className="ml-auto flex gap-1">
                  {prev && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setOpen(isOpen ? null : v.version)}
                      aria-expanded={isOpen}
                    >
                      {t("diff")}
                    </Button>
                  )}
                  {v.version !== latest && item.status !== "archived" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="cursor-pointer"
                      disabled={revert.isPending}
                      onClick={() => setReverting(v)}
                    >
                      {t("revert")}
                    </Button>
                  )}
                </div>
              </div>
              <p className="mt-1.5 line-clamp-2">{v.content}</p>
              <MotionCollapse open={isOpen && !!prev}>
                {prev && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <DiffBox
                      title={t("before", { n: prev.version })}
                      tone="old"
                      text={prev.content}
                      answer={prev.expected_answer}
                    />
                    <DiffBox
                      title={t("after", { n: v.version })}
                      tone="new"
                      text={v.content}
                      answer={v.expected_answer}
                    />
                  </div>
                )}
              </MotionCollapse>
            </li>
          );
        })}
      </ul>
      <Dialog
        open={reverting !== null}
        onOpenChange={(o) => !o && !revert.isPending && setReverting(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RotateCcw
                className="size-4 text-brand-primary-ink"
                aria-hidden
              />
              {t("revertConfirmTitle", { n: reverting?.version ?? 0 })}
            </DialogTitle>
            <DialogDescription>
              {t("revertConfirmBody", { n: reverting?.version ?? 0 })}
            </DialogDescription>
          </DialogHeader>
          {reverting && (
            <p className="line-clamp-4 rounded-xl bg-muted p-3 text-xs leading-relaxed text-foreground">
              {reverting.content}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="cursor-pointer"
              disabled={revert.isPending}
              onClick={() => setReverting(null)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              className="cursor-pointer gap-1.5 bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
              disabled={revert.isPending}
              onClick={() => reverting && revert.mutate(reverting.version)}
            >
              <RotateCcw className="size-3.5" aria-hidden />
              {t("revertConfirmAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function DiffBox({
  title,
  text,
  answer,
  tone,
}: {
  title: string;
  text: string;
  answer: string | null;
  tone: "old" | "new";
}) {
  return (
    <div
      className={
        tone === "old"
          ? "rounded-md border border-tone-rose/25 bg-tone-rose-soft p-2 text-xs"
          : "rounded-md border border-tone-mint/25 bg-tone-mint-soft p-2 text-xs"
      }
    >
      <p className="mb-1 font-semibold">{title}</p>
      <p className="whitespace-pre-wrap">{text}</p>
      {answer && (
        <p className="mt-1.5 whitespace-pre-wrap text-muted-foreground">
          {answer}
        </p>
      )}
    </div>
  );
}

function Links({ item }: { item: WorkItem }) {
  const t = useTranslations("qbank.history");
  const reducedMotion = useReducedMotion();
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [to, setTo] = useState("");
  const [type, setType] = useState<(typeof LINK_TYPES)[number]>("variant_of");
  const links = useQuery({
    queryKey: qbankKeys.links(user.id, item.id),
    queryFn: () => getLinks(item.id),
  });
  const invalidate = (targetId?: string) => {
    void cache.invalidateQueries({
      queryKey: qbankKeys.links(user.id, item.id),
    });
    void cache.invalidateQueries({
      queryKey: qbankKeys.events(user.id, item.id),
    });
    if (targetId) {
      void cache.invalidateQueries({
        queryKey: qbankKeys.links(user.id, targetId),
      });
    } else {
      void cache.invalidateQueries({
        queryKey: [...qbankKeys.all(user.id), "links"],
      });
    }
  };
  const [linkError, setLinkError] = useState("");
  const add = useMutation({
    mutationFn: () => addLink(item.id, to.trim(), type),
    onMutate: () => setLinkError(""),
    onSuccess: () => {
      setTo("");
      invalidate();
    },
    onError: (e) => {
      // A code that matches nothing, or the opposite link, is said under the box where it was typed.
      const issue = readFieldIssues(e).find((i) => i.field === "to");
      if (issue?.reason === "not_found") return setLinkError(t("linkNotFound"));
      if (issue?.reason === "duplicate") return setLinkError(t("linkReversed"));
      gooeyToast.error(errorMessage(e));
    },
  });
  const remove = useMutation({
    mutationFn: ({ id }: { id: string; otherId: string }) =>
      removeLink(item.id, id),
    onSuccess: (_, vars) => invalidate(vars.otherId),
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });
  return (
    <div className="space-y-3">
      <ul className="space-y-1.5">
        <AnimatePresence initial={false}>
          {(links.data ?? []).map((l) => (
            <motion.li
              key={l.id}
              initial={reducedMotion ? false : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: reducedMotion ? 0 : 0.16 }}
              className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm"
            >
              <Link2
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <span className="text-muted-foreground">
                {t(
                  `linkTypes.${l.direction}.${l.type}` as "linkTypes.outgoing.variant_of",
                )}
              </span>
              <Link
                href={`/recruiter/question-bank/${l.other.key}`}
                className="font-mono text-xs underline-offset-2 hover:underline"
              >
                {l.other.key}
              </Link>
              <span className="min-w-0 flex-1 truncate">{l.other.content}</span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t("removeLink")}
                onClick={() => remove.mutate({ id: l.id, otherId: l.other.id })}
              >
                <Trash2 className="size-4" />
              </Button>
            </motion.li>
          ))}
        </AnimatePresence>
        {links.data?.length === 0 && (
          <li className="text-sm text-muted-foreground">{t("noLinks")}</li>
        )}
      </ul>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (to.trim()) add.mutate();
        }}
      >
        <Select
          value={type}
          onValueChange={(v) => setType(v as (typeof LINK_TYPES)[number])}
        >
          <SelectTrigger className="h-9 w-44" aria-label={t("linkType")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LINK_TYPES.map((l) => (
              <SelectItem key={l} value={l}>
                {t(`linkTypes.outgoing.${l}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder={t("linkKeyPlaceholder")}
          className="h-9 w-40"
          aria-label={t("linkKey")}
        />
        <Button
          type="submit"
          variant="outline"
          disabled={!to.trim() || add.isPending}
        >
          {t("addLink")}
        </Button>
        {linkError && (
          <p role="alert" className="basis-full text-xs text-destructive">
            {linkError}
          </p>
        )}
      </form>
    </div>
  );
}

function Usage({ item }: { item: WorkItem }) {
  const t = useTranslations("qbank.history");
  const { date } = useFormatters();
  const dateTime = (v: string) => date(v, "localDateTime");
  return (
    <dl className="grid max-w-md grid-cols-2 gap-y-2 text-sm">
      <dt className="text-muted-foreground">{t("importCount")}</dt>
      <dd className="tabular-nums">{item.import_count}</dd>
      <dt className="text-muted-foreground">{t("postingsUsing")}</dt>
      <dd className="tabular-nums">{item.postings_using}</dd>
      <dt className="text-muted-foreground">{t("lastImported")}</dt>
      <dd>{item.last_imported_at ? dateTime(item.last_imported_at) : "—"}</dd>
      <dt className="col-span-2 mt-2 text-xs text-muted-foreground">
        {t("usageNote")}
      </dt>
    </dl>
  );
}
