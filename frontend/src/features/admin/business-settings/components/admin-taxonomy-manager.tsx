"use client";

import { readFieldIssues } from "@/lib/forms/server-field-errors";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import {
  Check,
  ChevronRight,
  FolderTree,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminClassificationFrameworks } from "./admin-classification-frameworks";
import {
  questionTopicEnvelopeSchema,
  reusableBankTopicsEnvelopeSchema,
  type QuestionTopic,
} from "@/features/recruiter/reusable-bank/schemas/reusable-bank-schema";
import { adminQuestionBankKeys } from "@/features/admin/question-bank/api/keys";
import { topicDotClass } from "@/features/recruiter/reusable-bank/utils/badge-styles";

const ADMIN_TOPICS_KEY = adminQuestionBankKeys.topics();
const MAX_DEPTH = 8; // question_topics_depth_check (migration 000072)

async function listAdminTopics(signal?: AbortSignal) {
  const res = await apiClient.get<unknown>("/admin/question-topics", {
    signal,
  });
  return reusableBankTopicsEnvelopeSchema.parse(res.data).data.topics;
}

async function createAdminTopic(body: { parent_id?: string; name: string }) {
  const res = await apiClient.post<unknown>("/admin/question-topics", body);
  return questionTopicEnvelopeSchema.parse(res.data).data;
}

async function updateAdminTopic(id: string, name: string) {
  const res = await apiClient.patch<unknown>(
    `/admin/question-topics/${encodeURIComponent(id)}`,
    { name },
  );
  return questionTopicEnvelopeSchema.parse(res.data).data;
}

async function deleteAdminTopic(id: string) {
  await apiClient.delete(`/admin/question-topics/${encodeURIComponent(id)}`);
}

type TreeNode = {
  topic: QuestionTopic;
  children: TreeNode[];
};

function countDescendants(node: TreeNode): number {
  return node.children.reduce(
    (sum, child) => sum + 1 + countDescendants(child),
    0,
  );
}

export function AdminTaxonomyManager() {
  const t = useTranslations("admin.taxonomy");
  const tCommon = useTranslations("common");
  const errorMessage = useApiErrorMessage();
  const cache = useQueryClient();
  const [newRootName, setNewRootName] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [addingUnder, setAddingUnder] = useState<string | null>(null);
  const [newChildName, setNewChildName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [deletingTarget, setDeletingTarget] = useState<{
    topic: QuestionTopic;
    descendantCount: number;
  } | null>(null);

  const query = useQuery({
    queryKey: ADMIN_TOPICS_KEY,
    queryFn: ({ signal }) => listAdminTopics(signal),
  });

  const invalidate = () =>
    void cache.invalidateQueries({ queryKey: ADMIN_TOPICS_KEY });

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const ensureExpanded = (id: string) => {
    setExpanded((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const createMut = useMutation({
    mutationFn: createAdminTopic,
    onSuccess: (created) => {
      invalidate();
      if (created.depth === 1) {
        setNewRootName("");
      } else {
        if (created.parent_id) ensureExpanded(created.parent_id);
        setAddingUnder(null);
        setNewChildName("");
      }
      gooeyToast.success(t("topics.toast.added", { name: created.name }));
    },
    onError: (err) => {
      gooeyToast.error(
        readFieldIssues(err).some((f) => f.reason === "duplicate")
          ? t("topics.toast.duplicate")
          : errorMessage(err, t("topics.toast.addFailed")),
      );
    },
  });

  const updateMut = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      updateAdminTopic(id, name),
    onSuccess: (updated) => {
      invalidate();
      setEditingId(null);
      setEditingName("");
      gooeyToast.success(t("topics.toast.renamed", { name: updated.name }));
    },
    onError: (err) => {
      gooeyToast.error(
        readFieldIssues(err).some((f) => f.reason === "duplicate")
          ? t("topics.toast.duplicate")
          : errorMessage(err, t("topics.toast.renameFailed")),
      );
    },
  });

  const deleteMut = useMutation({
    mutationFn: deleteAdminTopic,
    onSuccess: () => {
      invalidate();
      setDeletingTarget(null);
      gooeyToast.success(t("topics.toast.deleted"));
    },
    onError: (err) => {
      gooeyToast.error(errorMessage(err, t("topics.toast.deleteFailed")));
    },
  });

  const roots = useMemo<TreeNode[]>(() => {
    const topics = query.data ?? [];
    const byParent = new Map<string | null, QuestionTopic[]>();
    for (const item of topics) {
      const key = item.parent_id ?? null;
      const list = byParent.get(key) ?? [];
      list.push(item);
      byParent.set(key, list);
    }
    const build = (parentId: string | null): TreeNode[] =>
      (byParent.get(parentId) ?? []).map((topic) => ({
        topic,
        children: build(topic.id),
      }));
    return build(null);
  }, [query.data]);

  const busy =
    createMut.isPending || updateMut.isPending || deleteMut.isPending;

  return (
    <section className="w-full space-y-6">
      <PageHeader
        title={t("title")}
        description={t("description", { maxDepth: MAX_DEPTH })}
      />

      <Tabs defaultValue="topics" className="space-y-4">
        <TabsList aria-label={t("tabs.label")}>
          <TabsTrigger value="topics">{t("tabs.topics")}</TabsTrigger>
          <TabsTrigger value="frameworks">{t("tabs.frameworks")}</TabsTrigger>
        </TabsList>

        <TabsContent value="topics" className="space-y-4">
          <form
            className="flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              const name = newRootName.trim();
              if (!name || busy) return;
              createMut.mutate({ name });
            }}
          >
            <FolderTree
              className="ml-1 hidden size-4 shrink-0 text-muted-foreground sm:block"
              aria-hidden="true"
            />
            <Input
              value={newRootName}
              onChange={(e) => setNewRootName(e.target.value)}
              placeholder={t("topics.addRootPlaceholder")}
              aria-label={t("topics.addRootLabel")}
              className="h-9 w-full min-w-0 text-sm sm:min-w-56 sm:flex-1"
              disabled={busy}
            />
            <Button
              type="submit"
              size="sm"
              className="h-9 rounded-full px-4"
              disabled={busy || !newRootName.trim()}
            >
              {createMut.isPending && !addingUnder ? (
                <LoaderCircle
                  className="mr-1 size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Plus className="mr-1 size-4" aria-hidden="true" />
              )}
              {createMut.isPending && !addingUnder
                ? t("topics.adding")
                : t("topics.addTopic")}
            </Button>
          </form>

          {query.isPending ? (
            <div role="status" className="space-y-2.5">
              <span className="sr-only">{t("topics.loading")}</span>
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          ) : query.isError ? (
            <ErrorState
              title={t("topics.loadErrorTitle")}
              description={t("topics.loadErrorHint")}
              onRetry={() => void query.refetch()}
              isRetrying={query.isFetching}
              retryLabel={tCommon("actions.retry")}
            />
          ) : roots.length === 0 ? (
            <EmptyState
              icons={[FolderTree]}
              title={t("topics.emptyTitle")}
              description={t("topics.emptyDescription")}
            />
          ) : (
            <div className="space-y-2.5">
              {roots.map((root) => (
                <div
                  key={root.topic.id}
                  className="overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70"
                >
                  <TopicTreeNode
                    node={root}
                    isRoot
                    busy={busy}
                    expanded={expanded}
                    addingUnder={addingUnder}
                    newChildName={newChildName}
                    editingId={editingId}
                    editingName={editingName}
                    onToggle={toggleExpand}
                    onStartAdd={(id) => {
                      if (addingUnder === id) {
                        setAddingUnder(null);
                      } else {
                        ensureExpanded(id);
                        setAddingUnder(id);
                        setNewChildName("");
                      }
                    }}
                    onChangeNewChild={setNewChildName}
                    onConfirmAdd={(parentId, name) =>
                      createMut.mutate({ parent_id: parentId, name })
                    }
                    onCancelAdd={() => setAddingUnder(null)}
                    onStartEdit={(topic) => {
                      setEditingId(topic.id);
                      setEditingName(topic.name);
                    }}
                    onChangeEdit={setEditingName}
                    onConfirmEdit={(id, name) => updateMut.mutate({ id, name })}
                    onCancelEdit={() => setEditingId(null)}
                    onRequestDelete={(targetNode) =>
                      setDeletingTarget({
                        topic: targetNode.topic,
                        descendantCount: countDescendants(targetNode),
                      })
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="frameworks">
          <AdminClassificationFrameworks />
        </TabsContent>
      </Tabs>

      <Dialog
        open={Boolean(deletingTarget)}
        onOpenChange={(open) => {
          if (!open && !deleteMut.isPending) setDeletingTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md motion-reduce:animate-none">
          <DialogHeader>
            <DialogTitle>{t("topics.deleteDialog.title")}</DialogTitle>
            <DialogDescription>
              {deletingTarget && deletingTarget.descendantCount > 0
                ? t("topics.deleteDialog.descriptionWithChildren", {
                    name: deletingTarget.topic.name,
                    count: deletingTarget.descendantCount,
                  })
                : deletingTarget
                  ? t("topics.deleteDialog.description", {
                      name: deletingTarget.topic.name,
                    })
                  : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={deleteMut.isPending}
              onClick={() => setDeletingTarget(null)}
            >
              {t("topics.deleteDialog.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMut.isPending}
              onClick={() => {
                if (!deletingTarget || deleteMut.isPending) return;
                deleteMut.mutate(deletingTarget.topic.id);
              }}
            >
              {deleteMut.isPending && (
                <LoaderCircle
                  className="mr-1.5 size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              )}
              {deleteMut.isPending
                ? t("topics.deleteDialog.deleting")
                : t("topics.deleteDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function TopicTreeNode({
  node,
  isRoot = false,
  busy,
  expanded,
  addingUnder,
  newChildName,
  editingId,
  editingName,
  onToggle,
  onStartAdd,
  onChangeNewChild,
  onConfirmAdd,
  onCancelAdd,
  onStartEdit,
  onChangeEdit,
  onConfirmEdit,
  onCancelEdit,
  onRequestDelete,
}: {
  node: TreeNode;
  isRoot?: boolean;
  busy: boolean;
  expanded: Set<string>;
  addingUnder: string | null;
  newChildName: string;
  editingId: string | null;
  editingName: string;
  onToggle: (id: string) => void;
  onStartAdd: (id: string) => void;
  onChangeNewChild: (v: string) => void;
  onConfirmAdd: (parentId: string, name: string) => void;
  onCancelAdd: () => void;
  onStartEdit: (topic: QuestionTopic) => void;
  onChangeEdit: (v: string) => void;
  onConfirmEdit: (id: string, name: string) => void;
  onCancelEdit: () => void;
  onRequestDelete: (node: TreeNode) => void;
}) {
  const t = useTranslations("admin.taxonomy.topics");
  const { topic, children } = node;
  const hasChildren = children.length > 0;
  const isOpen = expanded.has(topic.id);
  const isEditing = editingId === topic.id;
  const isAddingHere = addingUnder === topic.id;
  const canNest = topic.depth < MAX_DEPTH;

  const labelContent = (
    <>
      {hasChildren ? (
        <ChevronRight
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-quick) motion-reduce:transition-none",
            isOpen && "rotate-90 text-foreground",
          )}
          aria-hidden="true"
        />
      ) : (
        <span className="size-4 shrink-0" aria-hidden="true" />
      )}
      {isRoot && (
        <span
          aria-hidden="true"
          className={cn(
            "size-2.5 shrink-0 rounded-full",
            topicDotClass(topic.path),
          )}
        />
      )}
      <span
        className={cn(
          "truncate",
          isRoot
            ? "text-sm font-semibold text-foreground"
            : hasChildren
              ? "text-sm font-medium text-foreground"
              : "text-sm text-foreground/85",
        )}
      >
        {topic.name}
      </span>
      {hasChildren && (
        <span className="text-xs text-muted-foreground tabular-nums">
          ({children.length})
        </span>
      )}
      {topic.question_count > 0 && (
        <Badge
          variant="secondary"
          className="h-5 rounded-full px-2 text-xs font-medium tabular-nums"
        >
          {t("questionCount", { count: topic.question_count })}
        </Badge>
      )}
    </>
  );

  const row = (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 transition-colors",
        isRoot ? "px-4 py-3" : "rounded-lg px-2.5 py-2",
        hasChildren && !isEditing && "hover:bg-muted/60",
      )}
    >
      {isEditing ? (
        <InlineRenameForm
          topicName={topic.name}
          value={editingName}
          onChange={onChangeEdit}
          disabled={busy}
          onCancel={onCancelEdit}
          onSave={() => onConfirmEdit(topic.id, editingName)}
        />
      ) : (
        <>
          {hasChildren ? (
            <button
              type="button"
              aria-expanded={isOpen}
              aria-label={t("toggleAria", {
                expanded: String(isOpen),
                name: topic.name,
              })}
              onClick={() => onToggle(topic.id)}
              className="flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {labelContent}
            </button>
          ) : (
            <div className="flex min-h-8 min-w-0 flex-1 items-center gap-2">
              {labelContent}
            </div>
          )}
          <div className="flex shrink-0 items-center gap-0.5">
            {canNest && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
                disabled={busy}
                onClick={() => onStartAdd(topic.id)}
              >
                <Plus className="mr-0.5 size-3" aria-hidden="true" />
                {t("addSubtopic")}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 rounded-full text-muted-foreground hover:text-foreground"
              aria-label={t("renameAria", { name: topic.name })}
              disabled={busy}
              onClick={() => onStartEdit(topic)}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 rounded-full text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
              aria-label={t("deleteAria", { name: topic.name })}
              disabled={busy}
              onClick={() => onRequestDelete(node)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </>
      )}
    </div>
  );

  const showChildren = (isOpen && hasChildren) || isAddingHere;

  return (
    <div>
      {row}
      {showChildren && (
        <div
          className={cn(
            "border-l border-border/80",
            isRoot ? "mb-3 ml-4 pr-2 sm:ml-6 sm:pr-3" : "ml-3 sm:ml-4",
          )}
        >
          {isOpen &&
            children.map((child) => (
              <div key={child.topic.id} className="relative pl-3 sm:pl-4">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-4 left-0 h-px w-3 bg-border/80 sm:w-3.5"
                />
                <TopicTreeNode
                  node={child}
                  busy={busy}
                  expanded={expanded}
                  addingUnder={addingUnder}
                  newChildName={newChildName}
                  editingId={editingId}
                  editingName={editingName}
                  onToggle={onToggle}
                  onStartAdd={onStartAdd}
                  onChangeNewChild={onChangeNewChild}
                  onConfirmAdd={onConfirmAdd}
                  onCancelAdd={onCancelAdd}
                  onStartEdit={onStartEdit}
                  onChangeEdit={onChangeEdit}
                  onConfirmEdit={onConfirmEdit}
                  onCancelEdit={onCancelEdit}
                  onRequestDelete={onRequestDelete}
                />
              </div>
            ))}
          {isAddingHere && (
            <form
              className="relative flex items-center gap-1.5 py-1.5 pl-3 sm:pl-4"
              onSubmit={(e) => {
                e.preventDefault();
                const name = newChildName.trim();
                if (!name || busy) return;
                onConfirmAdd(topic.id, name);
              }}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-5 left-0 h-px w-3 bg-border/80 sm:w-3.5"
              />
              <Input
                value={newChildName}
                onChange={(e) => onChangeNewChild(e.target.value)}
                placeholder={t("addSubtopicPlaceholder", { name: topic.name })}
                aria-label={t("addSubtopicLabel", { name: topic.name })}
                className="h-8 min-w-0 flex-1 text-xs"
                disabled={busy}
                autoFocus
              />
              <Button
                type="submit"
                size="icon"
                className="size-8 shrink-0 rounded-full"
                aria-label={t("confirmSave")}
                disabled={busy || !newChildName.trim()}
              >
                <Check className="size-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 shrink-0 rounded-full"
                aria-label={t("cancelEdit")}
                disabled={busy}
                onClick={onCancelAdd}
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function InlineRenameForm({
  topicName,
  value,
  onChange,
  disabled,
  onSave,
  onCancel,
}: {
  topicName: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("admin.taxonomy.topics");
  return (
    <form
      className="flex min-w-0 flex-1 items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim() && !disabled) onSave();
      }}
    >
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t("renameInputLabel", { name: topicName })}
        className="h-8 min-w-0 flex-1 text-sm"
        disabled={disabled}
        autoFocus
      />
      <Button
        type="submit"
        size="icon"
        className="size-8 shrink-0 rounded-full"
        aria-label={t("confirmSave")}
        disabled={disabled || !value.trim()}
      >
        <Check className="size-3.5" aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 shrink-0 rounded-full"
        aria-label={t("cancelEdit")}
        disabled={disabled}
        onClick={onCancel}
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </form>
  );
}
