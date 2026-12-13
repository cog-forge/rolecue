"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { apiClient } from "@/lib/api/client";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import {
  createCustomSubtopic,
  listReusableBankTopics,
  reusableBankKeys,
} from "@/features/recruiter/reusable-bank/api/reusable-bank";
import type { QuestionTopic } from "@/features/recruiter/reusable-bank/schemas/reusable-bank-schema";

type Node = QuestionTopic & { children: Node[] };

function buildTree(topics: QuestionTopic[]): Node[] {
  const byId = new Map<string, Node>(
    topics.map((t) => [t.id, { ...t, children: [] }]),
  );
  const roots: Node[] = [];
  for (const n of byId.values()) {
    const parent = n.parent_id ? byId.get(n.parent_id) : undefined;
    if (parent) parent.children.push(n);
    else roots.push(n);
  }
  const sort = (list: Node[]) => {
    list.sort((a, b) => a.name.localeCompare(b.name));
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

// "My topics": the shared topic tree plus the recruiter's own branches (for example Backend > Go > Arrays).
// Your own topics can be added under any topic, renamed and deleted when empty; shared ones are read-only.
// Each depth has its own colour so the levels of the tree read at a glance; connectors take the parent colour.
const DEPTH = [
  {
    dot: "bg-violet-500",
    line: "bg-violet-400/60",
    row: "bg-violet-500/10",
    count: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  },
  {
    dot: "bg-sky-500",
    line: "bg-sky-400/60",
    row: "bg-sky-500/8",
    count: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  },
  {
    dot: "bg-emerald-500",
    line: "bg-emerald-400/60",
    row: "bg-emerald-500/8",
    count: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  {
    dot: "bg-amber-500",
    line: "bg-amber-400/60",
    row: "bg-amber-500/8",
    count: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  {
    dot: "bg-rose-500",
    line: "bg-rose-400/60",
    row: "bg-rose-500/8",
    count: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  {
    dot: "bg-teal-500",
    line: "bg-teal-400/60",
    row: "bg-teal-500/8",
    count: "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  },
  {
    dot: "bg-fuchsia-500",
    line: "bg-fuchsia-400/60",
    row: "bg-fuchsia-500/8",
    count: "bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300",
  },
  {
    dot: "bg-orange-500",
    line: "bg-orange-400/60",
    row: "bg-orange-500/8",
    count: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  },
];

export function TopicsManager() {
  const t = useTranslations("qbank.topics");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const key = reusableBankKeys.topics(user.id);
  const topics = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => listReusableBankTopics(signal),
  });
  const tree = useMemo(() => buildTree(topics.data ?? []), [topics.data]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");

  const done = () => {
    setAdding(null);
    setEditing(null);
    setText("");
    void cache.invalidateQueries({ queryKey: key });
  };
  const onError = (e: unknown) => gooeyToast.error(errorMessage(e));

  const add = useMutation({
    mutationFn: (parentId: string) =>
      createCustomSubtopic({ parent_id: parentId, name: text.trim() }),
    onSuccess: (created) => {
      setOpen((s) => new Set(s).add(created.parent_id ?? ""));
      done();
    },
    onError,
  });
  const rename = useMutation({
    mutationFn: (id: string) =>
      apiClient.patch(`/recruiter/question-bank/topics/${id}`, {
        name: text.trim(),
      }),
    onSuccess: done,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiClient.delete(`/recruiter/question-bank/topics/${id}`),
    onSuccess: () => {
      gooeyToast.success(t("deleted"));
      done();
    },
    onError,
  });

  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const row = (n: Node, level: number, isLast = true) => {
    const isOpen = open.has(n.id);
    const tone = DEPTH[level % DEPTH.length];
    const parentTone = DEPTH[Math.max(0, level - 1) % DEPTH.length];
    return (
      <li key={n.id} className={cn("relative", level > 0 && "pl-5")}>
        {level > 0 && (
          <>
            {/* tree connector: a vertical rail that ends in a corner on the last sibling, plus the branch to this row */}
            <span
              aria-hidden
              className={cn(
                "absolute left-0 top-0 w-px",
                isLast ? "h-[1.1rem]" : "h-full",
                parentTone.line,
              )}
            />
            <span
              aria-hidden
              className={cn(
                "absolute top-[1.1rem] left-0 h-px w-4",
                parentTone.line,
              )}
            />
          </>
        )}
        <div
          className={cn(
            "group flex items-center gap-1 rounded-lg py-1 pr-1 pl-1 transition-colors hover:bg-muted/60",
            tone.row,
          )}
        >
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={isOpen ? t("collapse") : t("expand")}
            onClick={() => toggle(n.id)}
            className={cn(n.children.length === 0 && "invisible")}
          >
            {isOpen ? (
              <ChevronDown className="size-4" />
            ) : (
              <ChevronRight className="size-4" />
            )}
          </Button>
          {editing === n.id ? (
            <form
              className="flex flex-1 gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) rename.mutate(n.id);
              }}
            >
              <Input
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="h-8"
                maxLength={80}
                aria-label={t("name")}
              />
              <Button
                size="sm"
                type="submit"
                disabled={!text.trim() || rename.isPending}
              >
                {t("save")}
              </Button>
              <Button
                size="sm"
                type="button"
                variant="ghost"
                onClick={() => setEditing(null)}
              >
                {t("cancel")}
              </Button>
            </form>
          ) : (
            <>
              <span
                aria-hidden
                className={cn("size-2.5 shrink-0 rounded-full", tone.dot)}
              />
              <span
                className={cn(
                  "flex-1 truncate text-sm",
                  level === 0
                    ? "font-semibold"
                    : n.is_custom
                      ? "font-semibold"
                      : "text-foreground/90",
                )}
              >
                {n.name}
              </span>
              {n.is_custom && (
                <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-xs font-semibold text-violet-700 dark:text-violet-300">
                  {t("mine")}
                </span>
              )}
              <span
                className={cn(
                  "min-w-8 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums",
                  n.question_count > 0
                    ? tone.count
                    : "bg-muted text-muted-foreground",
                )}
                title={t("questionsUsing")}
              >
                {n.question_count}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 cursor-pointer gap-1 border-violet-400/60 bg-violet-500/10 px-2 text-xs font-semibold text-violet-700 hover:bg-violet-600 hover:text-white dark:text-violet-200"
                  aria-label={t("addChild")}
                  onClick={() => {
                    setAdding(n.id);
                    setText("");
                    setOpen((s) => new Set(s).add(n.id));
                  }}
                >
                  <Plus className="size-3.5" />
                  {t("add")}
                </Button>
                {n.is_custom && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("rename")}
                      onClick={() => {
                        setEditing(n.id);
                        setText(n.name);
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      aria-label={t("delete")}
                      onClick={() => remove.mutate(n.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
        {adding === n.id && (
          <form
            className="flex gap-1.5 py-1"
            style={{ paddingLeft: 36 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) add.mutate(n.id);
            }}
          >
            <Input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("newPlaceholder", { parent: n.name })}
              className="h-8 max-w-xs"
              maxLength={80}
              aria-label={t("name")}
            />
            <Button
              size="sm"
              type="submit"
              disabled={!text.trim() || add.isPending}
            >
              {t("add")}
            </Button>
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => setAdding(null)}
            >
              {t("cancel")}
            </Button>
          </form>
        )}
        {isOpen && n.children.length > 0 && (
          <ul className="ml-[0.9rem]">
            {n.children.map((c, i) =>
              row(c, level + 1, i === n.children.length - 1),
            )}
          </ul>
        )}
      </li>
    );
  };

  return (
    <section
      className="space-y-3 rounded-xl border p-4"
      aria-labelledby="topics-title"
    >
      <div>
        <h2 id="topics-title" className="text-lg font-semibold">
          {t("title")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>
      {topics.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : tree.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="max-h-[28rem] overflow-y-auto">
          {tree.map((n) => row(n, 0))}
        </ul>
      )}
    </section>
  );
}
