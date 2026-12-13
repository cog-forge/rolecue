"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gooeyToast } from "goey-toast";
import {
  BookOpen,
  ChevronRight,
  ExternalLink,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api/client";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import {
  classificationFrameworkEnvelopeSchema,
  classificationFrameworksEnvelopeSchema,
  type ClassificationFramework,
} from "@/features/recruiter/reusable-bank/schemas/reusable-bank-schema";
import { adminQuestionBankKeys } from "@/features/admin/question-bank/api/keys";
import { DIFFICULTY_BADGE_CLASS } from "@/features/recruiter/reusable-bank/utils/badge-styles";

const ADMIN_FRAMEWORKS_KEY = adminQuestionBankKeys.frameworks();

async function adminListFrameworks(signal?: AbortSignal) {
  const res = await apiClient.get<unknown>("/admin/classification-frameworks", {
    signal,
  });
  return classificationFrameworksEnvelopeSchema.parse(res.data).data.frameworks;
}

type UpsertPayload = {
  name: string;
  description: string;
  source_url: string;
  raw_content: string;
  is_default: boolean;
  is_active: boolean;
};

async function adminCreateFramework(body: UpsertPayload) {
  const res = await apiClient.post<unknown>(
    "/admin/classification-frameworks",
    body,
  );
  return classificationFrameworkEnvelopeSchema.parse(res.data).data;
}

async function adminUpdateFramework(id: string, body: UpsertPayload) {
  const res = await apiClient.patch<unknown>(
    `/admin/classification-frameworks/${encodeURIComponent(id)}`,
    body,
  );
  return classificationFrameworkEnvelopeSchema.parse(res.data).data;
}

async function adminSetDefaultFramework(id: string) {
  await apiClient.post(
    `/admin/classification-frameworks/${encodeURIComponent(id)}/set-default`,
  );
}

async function adminDeleteFramework(id: string) {
  await apiClient.delete(
    `/admin/classification-frameworks/${encodeURIComponent(id)}`,
  );
}

const TEMPLATE_CONTENT = `## Difficulty Mapping Rules
- Easy = Foundational recall or definitions.
- Medium = Applying concepts or explaining relationships.
- Hard = Diagnosing complex issues, evaluating trade-offs, or designing systems.

## Easy — Level 1
Retrieving facts, terminology, or simple definitions. Key verbs: define, list, name, recall, identify, what is.

## Medium — Level 2
Explaining how components work or implementing standard patterns. Key verbs: explain, describe, implement, configure, apply, compare.

## Hard — Level 3
Analyzing root causes, critiquing trade-offs, or architecting scalable systems. Key verbs: analyze, diagnose, troubleshoot, evaluate, justify, design, architect.`;

export function AdminClassificationFrameworks() {
  const errorMessage = useApiErrorMessage();
  const cache = useQueryClient();

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<ClassificationFramework | null>(null);
  const [deleting, setDeleting] = useState<ClassificationFramework | null>(
    null,
  );

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [rawContent, setRawContent] = useState("");
  const [isDefault, setIsDefault] = useState(false);

  const query = useQuery({
    queryKey: ADMIN_FRAMEWORKS_KEY,
    queryFn: ({ signal }) => adminListFrameworks(signal),
  });

  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ADMIN_FRAMEWORKS_KEY });
  };

  const createMut = useMutation({
    mutationFn: adminCreateFramework,
    onSuccess: (created) => {
      refresh();
      setEditorOpen(false);
      gooeyToast.success(
        `Created "${created.name}" (${created.chunk_count} RAG chunks indexed).`,
      );
    },
    onError: (err) =>
      gooeyToast.error(errorMessage(err, "Could not create framework.")),
  });

  const updateMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpsertPayload }) =>
      adminUpdateFramework(id, body),
    onSuccess: (updated) => {
      refresh();
      setEditorOpen(false);
      gooeyToast.success(
        `Updated "${updated.name}" (${updated.chunk_count} RAG chunks re-indexed).`,
      );
    },
    onError: (err) =>
      gooeyToast.error(errorMessage(err, "Could not update framework.")),
  });

  const setDefaultMut = useMutation({
    mutationFn: adminSetDefaultFramework,
    onSuccess: () => {
      refresh();
      gooeyToast.success("Updated default AI classification framework.");
    },
    onError: (err) =>
      gooeyToast.error(errorMessage(err, "Could not set default framework.")),
  });

  const deleteMut = useMutation({
    mutationFn: adminDeleteFramework,
    onSuccess: () => {
      refresh();
      setDeleting(null);
      gooeyToast.success("Deleted classification framework.");
    },
    onError: (err) =>
      gooeyToast.error(errorMessage(err, "Could not delete framework.")),
  });

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setSourceUrl("");
    setRawContent(TEMPLATE_CONTENT);
    setIsDefault(false);
    setEditorOpen(true);
  };

  const openEdit = (fw: ClassificationFramework) => {
    setEditing(fw);
    setName(fw.name);
    setDescription(fw.description);
    setSourceUrl(fw.source_url);
    setRawContent(fw.raw_content);
    setIsDefault(fw.is_default);
    setEditorOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const payload: UpsertPayload = {
      name: name.trim(),
      description: description.trim(),
      source_url: sourceUrl.trim(),
      raw_content: rawContent.trim(),
      is_default: isDefault,
      is_active: true,
    };
    if (!payload.name || !payload.raw_content) return;
    if (editing) {
      updateMut.mutate({ id: editing.id, body: payload });
    } else {
      createMut.mutate(payload);
    }
  };

  const frameworks = query.data ?? [];
  const busy =
    createMut.isPending ||
    updateMut.isPending ||
    setDefaultMut.isPending ||
    deleteMut.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <div className="space-y-0.5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Sparkles className="size-4 text-rolecue-brand dark:text-sky-400" />
            RAG Classification Frameworks
          </h2>
          <p className="text-xs text-muted-foreground">
            Manage pluggable difficulty rubrics (e.g., Bloom&apos;s Taxonomy,
            Webb&apos;s DOK, or custom company guidelines). Markdown sections
            are automatically chunked and indexed for AI retrieval.
          </p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="mr-1.5 size-4" />
          Add framework
        </Button>
      </div>

      {query.isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : (
        <div className="space-y-3">
          {frameworks.map((fw) => {
            const expanded = Boolean(expandedIds[fw.id]);
            return (
              <div
                key={fw.id}
                className="overflow-hidden rounded-xl border bg-card"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-foreground">
                        {fw.name}
                      </h3>
                      {fw.is_default && (
                        <Badge className="gap-1 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300">
                          <Star className="size-3 fill-current" />
                          Default
                        </Badge>
                      )}
                      <Badge variant="outline" className="text-xs tabular-nums">
                        <BookOpen className="mr-1 size-3" />
                        {fw.chunk_count} RAG chunks
                      </Badge>
                    </div>
                    {fw.description && (
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {fw.description}
                      </p>
                    )}
                    {fw.source_url && (
                      <a
                        href={fw.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-rolecue-brand hover:underline dark:text-sky-400"
                      >
                        {fw.source_url}
                        <ExternalLink className="size-3" />
                      </a>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {!fw.is_default && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setDefaultMut.mutate(fw.id)}
                      >
                        Set default
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      aria-label={`Edit ${fw.name}`}
                      disabled={busy}
                      onClick={() => openEdit(fw)}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground hover:text-destructive"
                      aria-label={`Delete ${fw.name}`}
                      disabled={busy || fw.is_default}
                      title={
                        fw.is_default
                          ? "Set another framework as default before deleting"
                          : "Delete framework"
                      }
                      onClick={() => setDeleting(fw)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>

                {fw.chunks.length > 0 && (
                  <div className="border-t bg-muted/20">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [fw.id]: !prev[fw.id],
                        }))
                      }
                      className="flex w-full cursor-pointer items-center gap-2 px-4 py-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                    >
                      <ChevronRight
                        className={`size-3.5 transition-transform ${
                          expanded ? "rotate-90" : ""
                        }`}
                      />
                      {expanded
                        ? "Hide indexed RAG chunks"
                        : `Inspect ${fw.chunks.length} indexed RAG chunks`}
                    </button>

                    {expanded && (
                      <div className="space-y-2 border-t px-4 py-3">
                        {fw.chunks.map((ch) => (
                          <div
                            key={ch.id}
                            className="space-y-1.5 rounded-lg border bg-card p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground">
                                #{ch.chunk_index + 1} · {ch.section_title}
                              </span>
                              {ch.difficulty_hint && (
                                <Badge
                                  variant="outline"
                                  className={`h-5 px-2 text-[10px] capitalize ${DIFFICULTY_BADGE_CLASS[ch.difficulty_hint]}`}
                                >
                                  {ch.difficulty_hint}
                                </Badge>
                              )}
                            </div>
                            <p className="leading-relaxed text-muted-foreground">
                              {ch.content}
                            </p>
                            {ch.keywords.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {ch.keywords.map((kw) => (
                                  <span
                                    key={kw}
                                    className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                                  >
                                    {kw}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Framework Dialog */}
      <Dialog
        open={editorOpen}
        onOpenChange={(open) => !open && !busy && setEditorOpen(false)}
      >
        <DialogContent className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <DialogHeader className="border-b px-6 py-4">
            <DialogTitle className="text-lg font-bold">
              {editing
                ? `Edit ${editing.name}`
                : "Add Classification Framework"}
            </DialogTitle>
            <DialogDescription>
              Use Markdown headings (<code>## Easy — ...</code>,{" "}
              <code>## Medium — ...</code>, <code>## Hard — ...</code>) and a{" "}
              <code>Key verbs:</code> list so the RAG chunker indexes each level
              cleanly.
            </DialogDescription>
          </DialogHeader>

          <form
            id="framework-editor-form"
            onSubmit={handleSave}
            className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="fw-name">Framework name</Label>
                <Input
                  id="fw-name"
                  required
                  value={name}
                  placeholder="e.g., SFIA Competency Rubric"
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fw-source">Reference URL (optional)</Label>
                <Input
                  id="fw-source"
                  value={sourceUrl}
                  placeholder="https://..."
                  onChange={(e) => setSourceUrl(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fw-desc">Short description</Label>
              <Input
                id="fw-desc"
                value={description}
                placeholder="Briefly describe how this framework evaluates question difficulty."
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fw-content">
                Knowledge document (Markdown / Text)
              </Label>
              <Textarea
                id="fw-content"
                required
                rows={12}
                className="font-mono text-xs leading-relaxed"
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
              />
            </div>
          </form>

          <DialogFooter className="mx-0 mb-0 shrink-0 gap-2.5 border-t bg-muted/30 px-6 py-4 sm:gap-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setEditorOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" form="framework-editor-form" disabled={busy}>
              {editing ? "Save & re-index chunks" : "Create & index chunks"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && !busy && setDeleting(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete framework?</DialogTitle>
            <DialogDescription>
              Delete <strong>{deleting?.name}</strong> and all{" "}
              {deleting?.chunk_count} indexed RAG chunks? Existing questions in
              Question Banks are not affected.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => deleting && deleteMut.mutate(deleting.id)}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
