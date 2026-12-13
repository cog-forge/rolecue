"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gooeyToast } from "goey-toast";
import {
  Check,
  ChevronRight,
  FolderTree,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
const MAX_DEPTH = 6;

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

export function AdminTaxonomyManager() {
  const cache = useQueryClient();
  const [newRootName, setNewRootName] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [addingUnder, setAddingUnder] = useState<string | null>(null);
  const [newChildName, setNewChildName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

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
      gooeyToast.success(`Added "${created.name}"`);
    },
    onError: () => {
      gooeyToast.error("Could not add topic. Check for duplicate names.");
    },
  });

  const updateMut = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      updateAdminTopic(id, name),
    onSuccess: (updated) => {
      invalidate();
      setEditingId(null);
      setEditingName("");
      gooeyToast.success(`Renamed to "${updated.name}"`);
    },
    onError: () => {
      gooeyToast.error("Could not rename topic.");
    },
  });

  const deleteMut = useMutation({
    mutationFn: deleteAdminTopic,
    onSuccess: () => {
      invalidate();
      gooeyToast.success("Topic removed. Existing questions were kept intact.");
    },
    onError: () => {
      gooeyToast.error("Could not delete topic.");
    },
  });

  const roots = useMemo<TreeNode[]>(() => {
    const topics = query.data ?? [];
    const byParent = new Map<string | null, QuestionTopic[]>();
    for (const t of topics) {
      const key = t.parent_id ?? null;
      const list = byParent.get(key) ?? [];
      list.push(t);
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
    <section className="mx-auto w-full max-w-4xl space-y-6">
      <PageHeader
        title="Question Taxonomy & AI Frameworks"
        description={`Organize Topics (up to ${MAX_DEPTH} levels) and configure pluggable RAG Classification Frameworks (Bloom's Taxonomy, Webb's DOK, or custom rubrics) used by AI categorization.`}
      />

      <Tabs defaultValue="topics" className="space-y-4">
        <TabsList>
          <TabsTrigger value="topics">Topic Tree</TabsTrigger>
          <TabsTrigger value="frameworks">
            Classification Frameworks (RAG)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="topics" className="space-y-4">
          <form
            className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              const name = newRootName.trim();
              if (!name || busy) return;
              createMut.mutate({ name });
            }}
          >
            <FolderTree
              className="ml-1 size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={newRootName}
              onChange={(e) => setNewRootName(e.target.value)}
              placeholder="Add a new top-level topic (e.g. Software Engineering)…"
              className="h-9 min-w-56 flex-1 text-sm"
              disabled={busy}
            />
            <Button
              type="submit"
              size="sm"
              className="h-9 rounded-full px-4"
              disabled={busy || !newRootName.trim()}
            >
              <Plus className="mr-1 size-4" />
              Add topic
            </Button>
          </form>

          {query.isPending ? (
            <div className="space-y-2.5">
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          ) : roots.length === 0 ? (
            <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              No topics configured yet. Add your first top-level topic above.
            </p>
          ) : (
            <div className="space-y-2.5">
              {roots.map((root) => (
                <div
                  key={root.topic.id}
                  className="overflow-hidden rounded-xl border bg-card"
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
                    onDelete={(id) => deleteMut.mutate(id)}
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
  onDelete,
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
  onDelete: (id: string) => void;
}) {
  const { topic, children } = node;
  const hasChildren = children.length > 0;
  const isOpen = expanded.has(topic.id);
  const isEditing = editingId === topic.id;
  const isAddingHere = addingUnder === topic.id;
  const canNest = topic.depth < MAX_DEPTH;

  const row = (
    <div
      className={cn(
        "flex items-center justify-between gap-2 transition-colors",
        isRoot ? "px-4 py-3" : "rounded-lg px-2.5 py-2",
        hasChildren && !isEditing && "cursor-pointer hover:bg-muted/60",
        !hasChildren && "cursor-default",
      )}
      onClick={() => {
        if (hasChildren && !isEditing) onToggle(topic.id);
      }}
    >
      {isEditing ? (
        <InlineRenameForm
          value={editingName}
          onChange={onChangeEdit}
          disabled={busy}
          onCancel={onCancelEdit}
          onSave={() => onConfirmEdit(topic.id, editingName)}
        />
      ) : (
        <>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {hasChildren ? (
              <ChevronRight
                className={cn(
                  "size-4 shrink-0 text-muted-foreground transition-transform duration-150",
                  isOpen && "rotate-90 text-foreground",
                )}
                aria-hidden
              />
            ) : (
              <span className="size-4 shrink-0" aria-hidden />
            )}
            {isRoot && (
              <span
                aria-hidden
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
                className="h-5 rounded-full px-2 text-[11px] font-medium tabular-nums"
              >
                {topic.question_count} Q
              </Badge>
            )}
          </div>
          <div
            className="flex shrink-0 items-center gap-0.5"
            onClick={(e) => e.stopPropagation()}
          >
            {canNest && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
                disabled={busy}
                onClick={() => onStartAdd(topic.id)}
              >
                <Plus className="mr-0.5 size-3" />
                Subtopic
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 rounded-full text-muted-foreground hover:text-foreground"
              aria-label={`Rename ${topic.name}`}
              disabled={busy}
              onClick={() => onStartEdit(topic)}
            >
              <Pencil className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 rounded-full text-destructive/80 hover:bg-destructive/10 hover:text-destructive"
              aria-label={`Delete ${topic.name}`}
              disabled={busy}
              onClick={() => onDelete(topic.id)}
            >
              <Trash2 className="size-3.5" />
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
            isRoot ? "mb-3 ml-6 pr-3" : "ml-4",
          )}
        >
          {isOpen &&
            children.map((child) => (
              <div key={child.topic.id} className="relative pl-4">
                <span
                  aria-hidden
                  className="pointer-events-none absolute top-4 left-0 h-px w-3.5 bg-border/80"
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
                  onDelete={onDelete}
                />
              </div>
            ))}
          {isAddingHere && (
            <form
              className="relative flex items-center gap-1.5 py-1.5 pl-4"
              onSubmit={(e) => {
                e.preventDefault();
                const name = newChildName.trim();
                if (!name || busy) return;
                onConfirmAdd(topic.id, name);
              }}
            >
              <span
                aria-hidden
                className="pointer-events-none absolute top-5 left-0 h-px w-3.5 bg-border/80"
              />
              <Input
                value={newChildName}
                onChange={(e) => onChangeNewChild(e.target.value)}
                placeholder={`New subtopic under ${topic.name}…`}
                className="h-8 flex-1 text-xs"
                disabled={busy}
                autoFocus
              />
              <Button
                type="submit"
                size="icon"
                className="size-8 rounded-full"
                disabled={busy || !newChildName.trim()}
              >
                <Check className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 rounded-full"
                disabled={busy}
                onClick={onCancelAdd}
              >
                <X className="size-3.5" />
              </Button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function InlineRenameForm({
  value,
  onChange,
  disabled,
  onSave,
  onCancel,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="flex flex-1 items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim() && !disabled) onSave();
      }}
    >
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 flex-1 text-sm"
        disabled={disabled}
        autoFocus
      />
      <Button
        type="submit"
        size="icon"
        className="size-8 rounded-full"
        disabled={disabled || !value.trim()}
      >
        <Check className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 rounded-full"
        disabled={disabled}
        onClick={onCancel}
      >
        <X className="size-3.5" />
      </Button>
    </form>
  );
}
