"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { MotionCollapse } from "@/components/motion";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { apiClient } from "@/lib/api/client";
import { FieldError } from "@/components/ui/field";
import { useServerFieldErrors } from "@/lib/forms/use-server-field-errors";
import { onlyFields } from "@/lib/forms/server-field-errors";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import { invalidateQuestionBankCaches } from "../api/invalidate";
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
// The API refuses a sub-topic under a topic that is already on this level.
const MAX_TOPIC_DEPTH = 8;
const ROOT_ADD = "__root__";
const ROW_H = "h-8"; // one row is 2rem; the branch of a connector meets its middle (1rem)

function IconAction({
  label,
  tone,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  tone: "add" | "edit" | "delete";
  onClick: () => void;
  /** Stays focusable so the tooltip can say why the action is unavailable. */
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-disabled={disabled || undefined}
          onClick={disabled ? undefined : onClick}
          className={cn(
            "size-6 cursor-pointer",
            disabled &&
              "cursor-not-allowed opacity-40 hover:bg-transparent hover:text-muted-foreground",
            tone === "delete"
              ? "text-muted-foreground hover:bg-tone-rose-soft hover:text-tone-rose"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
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
  const [formRef, fieldErrors] = useServerFieldErrors<HTMLElement>();
  const key = reusableBankKeys.topics(user.id);
  const topics = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => listReusableBankTopics(signal),
    staleTime: 5 * 60_000,
  });
  const tree = useMemo(() => buildTree(topics.data ?? []), [topics.data]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Node | null>(null);
  const [text, setText] = useState("");

  const done = () => {
    fieldErrors.clear();
    setAdding(null);
    setEditing(null);
    setText("");
    void invalidateQuestionBankCaches(cache, user.id, "metadata");
  };
  const onError = (e: unknown) => gooeyToast.error(errorMessage(e));
  // A refused name is shown under the name box that sent it; anything else is a toast.
  const onNameError = (e: unknown) => {
    if (!fieldErrors.capture(e, onlyFields("name"))) onError(e);
  };
  const onNameChange = (value: string) => {
    setText(value);
    fieldErrors.clear("name");
  };

  const add = useMutation({
    mutationFn: (parentId: string | null) =>
      createCustomSubtopic(
        parentId
          ? { parent_id: parentId, name: text.trim() }
          : { name: text.trim() },
      ),
    onSuccess: (created) => {
      if (created.parent_id) {
        setOpen((s) => new Set(s).add(created.parent_id!));
      }
      done();
    },
    onError: onNameError,
  });
  const rename = useMutation({
    mutationFn: (id: string) =>
      apiClient.patch(`/recruiter/question-bank/topics/${id}`, {
        name: text.trim(),
      }),
    onSuccess: done,
    onError: onNameError,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiClient.delete(`/recruiter/question-bank/topics/${id}`),
    onSuccess: () => {
      setDeleting(null);
      gooeyToast.success(t("deleted"));
      done();
    },
    onError: (e) => {
      setDeleting(null);
      onError(e);
    },
  });

  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const addError = add.isError ? fieldErrors.errors.name : undefined;
  const renameError = rename.isError ? fieldErrors.errors.name : undefined;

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
                isLast ? "h-4" : "h-full",
              )}
            />
            <span
              aria-hidden
              className="absolute top-4 left-0 h-px w-4 bg-border"
            />
          </>
        )}
        <div
          className={cn(
            "group flex items-center gap-1.5 rounded-md pr-1 pl-0.5 transition-colors hover:bg-muted/60",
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
            <ChevronRight
              className={cn(
                "size-4 transition-transform duration-(--duration-quick) motion-reduce:transition-none",
                isOpen && "rotate-90",
              )}
            />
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
                onChange={(e) => onNameChange(e.target.value)}
                className="h-7"
                maxLength={80}
                aria-label={t("name")}
                aria-invalid={!!renameError}
                aria-describedby={renameError ? "topic-name-error" : undefined}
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
                )}
                title={n.name}
              >
                {n.name}
              </span>
              <span
                className="shrink-0 text-xs text-muted-foreground tabular-nums"
                title={t("questionsUsing")}
              >
                {n.question_count}
              </span>
              <div className="flex shrink-0 items-center gap-0.5">
                {n.depth < MAX_TOPIC_DEPTH && (
                  <IconAction
                    label={t("addChild")}
                    tone="add"
                    onClick={() => {
                      setEditing(null);
                      setAdding(n.id);
                      setText("");
                      setOpen((s) => new Set(s).add(n.id));
                    }}
                  >
                    <Plus className="size-3.5" />
                  </IconAction>
                )}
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
                      onClick={() => setDeleting(n)}
                    >
                      <Trash2 className="size-3.5" />
                    </IconAction>
                  </>
                )}
              </div>
            </>
          )}
        </div>
        {editing === n.id && renameError && (
          <FieldError id="topic-name-error" className="py-1 pl-8 text-xs">
            {renameError}
          </FieldError>
        )}
        <MotionCollapse open={adding === n.id}>
          <form
            className="flex gap-1.5 py-1"
            style={{ paddingLeft: 32 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) add.mutate(n.id);
            }}
          >
            <Input
              autoFocus
              value={text}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder={t("newPlaceholder", { parent: n.name })}
              className="h-7 max-w-xs"
              maxLength={80}
              aria-label={t("name")}
              aria-invalid={!!addError}
              aria-describedby={addError ? "topic-name-error" : undefined}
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
          {adding === n.id && addError && (
            <FieldError id="topic-name-error" className="pb-1 pl-8 text-xs">
              {addError}
            </FieldError>
          )}
        </MotionCollapse>
        <MotionCollapse open={isOpen && n.children.length > 0}>
          <ul className="ml-3 space-y-0.5">
            {n.children.map((c, i) =>
              row(c, level + 1, i === n.children.length - 1),
            )}
          </ul>
        </MotionCollapse>
      </li>
    );
  };

  return (
    <section
      ref={formRef}
      className="space-y-3 rounded-2xl p-4 bg-card shadow-card ring-1 ring-border/70"
      aria-labelledby="topics-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="topics-title" className="text-xl leading-tight font-bold">
            {t("title")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("description", { max: MAX_TOPIC_DEPTH })}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          className="h-9 shrink-0 cursor-pointer gap-1.5 bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
          onClick={() => {
            setEditing(null);
            setAdding(ROOT_ADD);
            setText("");
          }}
        >
          <Plus className="size-4" aria-hidden />
          {t("addRoot")}
        </Button>
      </div>
      <MotionCollapse open={adding === ROOT_ADD}>
        <form
          className="flex gap-1.5 py-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) add.mutate(null);
          }}
        >
          <Input
            autoFocus
            value={text}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder={t("newRootPlaceholder")}
            className="h-8 max-w-xs"
            maxLength={80}
            aria-label={t("name")}
            aria-invalid={!!addError}
            aria-describedby={addError ? "topic-name-error" : undefined}
          />
          <Button
            size="sm"
            type="submit"
            className="h-8 cursor-pointer bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
            disabled={!text.trim() || add.isPending}
          >
            {t("add")}
          </Button>
          <Button
            size="sm"
            type="button"
            variant="ghost"
            className="h-8 cursor-pointer"
            onClick={() => setAdding(null)}
          >
            {t("cancel")}
          </Button>
        </form>
        {adding === ROOT_ADD && addError && (
          <FieldError id="topic-name-error" className="pb-1 text-xs">
            {addError}
          </FieldError>
        )}
      </MotionCollapse>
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
      <Dialog
        open={deleting !== null}
        onOpenChange={(o) => !o && !remove.isPending && setDeleting(null)}
      >
        <DialogContent closeClassName="rounded-full bg-tone-rose-soft text-tone-rose hover:bg-tone-rose hover:text-background">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-tone-rose">
              <Trash2 className="size-5" aria-hidden />
              {t("deleteTitle", { name: deleting?.name ?? "" })}
            </DialogTitle>
            <DialogDescription>
              {t("deleteBody", { count: deleting?.question_count ?? 0 })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="cursor-pointer"
              disabled={remove.isPending}
              onClick={() => setDeleting(null)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="cursor-pointer gap-1.5 bg-tone-rose text-background shadow-none hover:bg-tone-rose/90"
              disabled={remove.isPending}
              onClick={() => deleting && remove.mutate(deleting.id)}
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
