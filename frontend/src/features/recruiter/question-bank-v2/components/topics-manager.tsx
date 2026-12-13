"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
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
// One accent only: the tree itself carries the structure (rails and corners), so colour is kept for what matters,
// the question count and the actions.
const ROW_H = "h-7"; // one row is 1.75rem; the branch of a connector meets its middle (0.875rem)

function IconAction({
  label,
  tone,
  onClick,
  children,
}: {
  label: string;
  tone: "add" | "edit" | "delete";
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          onClick={onClick}
          className={cn(
            "size-6 cursor-pointer",
            tone === "delete"
              ? "text-rose-600 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-400"
              : "text-brand-primary-ink hover:bg-brand-primary/15 ",
          )}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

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
    return (
      <li key={n.id} className={cn("relative", level > 0 && "pl-5")}>
        {level > 0 && (
          <>
            {/* tree connector: a rail that ends in a corner on the last sibling, plus the branch to this row */}
            <span
              aria-hidden
              className={cn(
                "absolute top-0 left-0 w-px bg-border",
                isLast ? "h-3.5" : "h-full",
              )}
            />
            <span
              aria-hidden
              className="absolute top-3.5 left-0 h-px w-4 bg-border"
            />
          </>
        )}
        <div
          className={cn(
            "group flex items-center gap-1.5 rounded-md pr-1 pl-0.5 transition-colors hover:bg-brand-primary/8",
            ROW_H,
          )}
        >
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={isOpen ? t("collapse") : t("expand")}
            onClick={() => toggle(n.id)}
            className={cn(
              "size-6 cursor-pointer",
              n.children.length === 0 && "invisible",
            )}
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
                className="h-7"
                maxLength={80}
                aria-label={t("name")}
              />
              <Button
                size="sm"
                type="submit"
                className="h-7 cursor-pointer"
                disabled={!text.trim() || rename.isPending}
              >
                {t("save")}
              </Button>
              <Button
                size="sm"
                type="button"
                variant="ghost"
                className="h-7 cursor-pointer"
                onClick={() => setEditing(null)}
              >
                {t("cancel")}
              </Button>
            </form>
          ) : (
            <>
              <span
                className={cn(
                  "min-w-0 truncate text-sm",
                  level === 0 ? "font-semibold" : "text-foreground/90",
                  n.is_custom && "font-medium",
                )}
                title={n.name}
              >
                {n.name}
              </span>
              <span
                className={cn(
                  "shrink-0 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold tabular-nums",
                  n.question_count > 0
                    ? "bg-brand-primary/15 text-brand-primary-ink "
                    : "bg-muted text-muted-foreground",
                )}
                title={t("questionsUsing")}
              >
                {n.question_count}
              </span>
              <div className="ml-auto flex shrink-0 items-center gap-0.5">
                <IconAction
                  label={t("addChild")}
                  tone="add"
                  onClick={() => {
                    setAdding(n.id);
                    setText("");
                    setOpen((s) => new Set(s).add(n.id));
                  }}
                >
                  <Plus className="size-3.5" />
                </IconAction>
                {n.is_custom && (
                  <>
                    <IconAction
                      label={t("rename")}
                      tone="edit"
                      onClick={() => {
                        setEditing(n.id);
                        setText(n.name);
                      }}
                    >
                      <Pencil className="size-3.5" />
                    </IconAction>
                    <IconAction
                      label={t("delete")}
                      tone="delete"
                      onClick={() => remove.mutate(n.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </IconAction>
                  </>
                )}
              </div>
            </>
          )}
        </div>
        {adding === n.id && (
          <form
            className="flex gap-1.5 py-0.5"
            style={{ paddingLeft: 32 }}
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
              className="h-7 max-w-xs"
              maxLength={80}
              aria-label={t("name")}
            />
            <Button
              size="sm"
              type="submit"
              className="h-7 cursor-pointer bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
              disabled={!text.trim() || add.isPending}
            >
              {t("add")}
            </Button>
            <Button
              size="sm"
              type="button"
              variant="ghost"
              className="h-7 cursor-pointer"
              onClick={() => setAdding(null)}
            >
              {t("cancel")}
            </Button>
          </form>
        )}
        {isOpen && n.children.length > 0 && (
          <ul className="ml-3">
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
        <TooltipProvider delayDuration={150}>
          <ul className="max-h-[28rem] overflow-y-auto pr-1">
            {tree.map((n) => row(n, 0))}
          </ul>
        </TooltipProvider>
      )}
    </section>
  );
}
