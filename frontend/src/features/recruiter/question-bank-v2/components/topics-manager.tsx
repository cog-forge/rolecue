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
  const byId = new Map<string, Node>(topics.map((t) => [t.id, { ...t, children: [] }]));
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
export function TopicsManager() {
  const t = useTranslations("qbank.topics");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const key = reusableBankKeys.topics(user.id);
  const topics = useQuery({ queryKey: key, queryFn: ({ signal }) => listReusableBankTopics(signal) });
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
    mutationFn: (parentId: string) => createCustomSubtopic({ parent_id: parentId, name: text.trim() }),
    onSuccess: (created) => {
      setOpen((s) => new Set(s).add(created.parent_id ?? ""));
      done();
    },
    onError,
  });
  const rename = useMutation({
    mutationFn: (id: string) => apiClient.patch(`/recruiter/question-bank/topics/${id}`, { name: text.trim() }),
    onSuccess: done,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/recruiter/question-bank/topics/${id}`),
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

  const row = (n: Node, level: number) => {
    const isOpen = open.has(n.id);
    return (
      <li key={n.id}>
        <div
          className={cn(
            "group flex items-center gap-1 rounded-lg border-l-2 py-1 pr-1 transition-colors hover:bg-muted/60",
            n.is_custom ? "border-violet-500 bg-violet-500/5" : "border-transparent",
          )}
          style={{ marginLeft: level * 20, paddingLeft: 4 }}
        >
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={isOpen ? t("collapse") : t("expand")}
            onClick={() => toggle(n.id)}
            className={cn(n.children.length === 0 && "invisible")}
          >
            {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </Button>
          {editing === n.id ? (
            <form
              className="flex flex-1 gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) rename.mutate(n.id);
              }}
            >
              <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} className="h-8" maxLength={80} aria-label={t("name")} />
              <Button size="sm" type="submit" disabled={!text.trim() || rename.isPending}>
                {t("save")}
              </Button>
              <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>
                {t("cancel")}
              </Button>
            </form>
          ) : (
            <>
              <span className={cn("flex-1 truncate text-sm", n.is_custom ? "font-semibold" : "text-foreground/80")}>{n.name}</span>
              {n.is_custom && <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-xs font-semibold text-violet-700 dark:text-violet-300">{t("mine")}</span>}
              <span
                className={cn("min-w-8 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums", n.question_count > 0 ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground")}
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
                    <Button variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" aria-label={t("delete")} onClick={() => remove.mutate(n.id)}>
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
            style={{ paddingLeft: (level + 1) * 20 + 32 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) add.mutate(n.id);
            }}
          >
            <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t("newPlaceholder", { parent: n.name })} className="h-8 max-w-xs" maxLength={80} aria-label={t("name")} />
            <Button size="sm" type="submit" disabled={!text.trim() || add.isPending}>
              {t("add")}
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setAdding(null)}>
              {t("cancel")}
            </Button>
          </form>
        )}
        {isOpen && n.children.length > 0 && <ul>{n.children.map((c) => row(c, level + 1))}</ul>}
      </li>
    );
  };

  return (
    <section className="space-y-3 rounded-xl border p-4" aria-labelledby="topics-title">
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
        <ul className="max-h-[28rem] overflow-y-auto">{tree.map((n) => row(n, 0))}</ul>
      )}
    </section>
  );
}
