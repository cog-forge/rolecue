"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import {
  BookOpen,
  ChevronRight,
  ExternalLink,
  LoaderCircle,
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
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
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
  const t = useTranslations("admin.taxonomy.frameworks");
  const tCommon = useTranslations("common");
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
        t("toast.created", {
          name: created.name,
          count: created.chunk_count,
        }),
      );
    },
    onError: (err) =>
      gooeyToast.error(errorMessage(err, t("toast.createFailed"))),
  });

  const updateMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpsertPayload }) =>
      adminUpdateFramework(id, body),
    onSuccess: (updated) => {
      refresh();
      setEditorOpen(false);
      gooeyToast.success(
        t("toast.updated", {
          name: updated.name,
          count: updated.chunk_count,
        }),
      );
    },
    onError: (err) =>
      gooeyToast.error(errorMessage(err, t("toast.updateFailed"))),
  });

  const setDefaultMut = useMutation({
    mutationFn: adminSetDefaultFramework,
    onSuccess: () => {
      refresh();
      gooeyToast.success(t("toast.defaultUpdated"));
    },
    onError: (err) =>
      gooeyToast.error(errorMessage(err, t("toast.defaultFailed"))),
  });

  const deleteMut = useMutation({
    mutationFn: adminDeleteFramework,
    onSuccess: () => {
      refresh();
      setDeleting(null);
      gooeyToast.success(t("toast.deleted"));
    },
    onError: (err) =>
      gooeyToast.error(errorMessage(err, t("toast.deleteFailed"))),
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

  const frameworks = query.data ?? [];
  const savingEditor = createMut.isPending || updateMut.isPending;
  const busy = savingEditor || setDefaultMut.isPending || deleteMut.isPending;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card shadow-card ring-1 ring-border/70 p-4">
        <div className="min-w-0 flex-1 space-y-0.5">
          <h2 className="flex items-center gap-2 text-xl leading-tight font-bold text-foreground">
            <Sparkles
              className="size-4 shrink-0 text-rolecue-brand"
              aria-hidden="true"
            />
            {t("heading")}
          </h2>
          <p className="text-xs text-muted-foreground">{t("description")}</p>
        </div>
        <Button type="button" size="sm" onClick={openCreate}>
          <Plus className="mr-1.5 size-4" aria-hidden="true" />
          {t("add")}
        </Button>
      </div>

      {query.isPending ? (
        <div role="status" className="space-y-3">
          <span className="sr-only">{t("loading")}</span>
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : query.isError ? (
        <ErrorState
          title={t("loadErrorTitle")}
          description={t("loadErrorHint")}
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
          retryLabel={tCommon("actions.retry")}
        />
      ) : frameworks.length === 0 ? (
        <EmptyState
          icons={[BookOpen, Sparkles]}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
          action={{
            label: t("add"),
            onClick: openCreate,
            icon: Plus,
          }}
        />
      ) : (
        <div className="space-y-3">
          {frameworks.map((fw) => {
            const expanded = Boolean(expandedIds[fw.id]);
            return (
              <div
                key={fw.id}
                className="overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-border/70"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 p-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-foreground">
                        {fw.name}
                      </h3>
                      {fw.is_default && (
                        <Badge
                          variant="outline"
                          className="gap-1 border-transparent bg-[var(--rolecue-status-on-bg)] text-[var(--rolecue-status-on-ink)]"
                        >
                          <Star
                            className="size-3 fill-current"
                            aria-hidden="true"
                          />
                          {t("defaultBadge")}
                        </Badge>
                      )}
                      <Badge variant="outline" className="text-xs tabular-nums">
                        <BookOpen className="mr-1 size-3" aria-hidden="true" />
                        {t("chunkCount", { count: fw.chunk_count })}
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
                        className="inline-flex max-w-full items-center gap-1 rounded-sm text-xs break-all text-rolecue-brand outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {fw.source_url}
                        <ExternalLink
                          className="size-3 shrink-0"
                          aria-hidden="true"
                        />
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
                        {setDefaultMut.isPending &&
                          setDefaultMut.variables === fw.id && (
                            <LoaderCircle
                              className="mr-1 size-3.5 animate-spin motion-reduce:animate-none"
                              aria-hidden="true"
                            />
                          )}
                        {setDefaultMut.isPending &&
                        setDefaultMut.variables === fw.id
                          ? t("settingDefault")
                          : t("setDefault")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      aria-label={t("editAria", { name: fw.name })}
                      disabled={busy}
                      onClick={() => openEdit(fw)}
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 text-muted-foreground hover:text-destructive"
                      aria-label={t("deleteAria", { name: fw.name })}
                      disabled={busy || fw.is_default}
                      title={
                        fw.is_default
                          ? t("deleteDefaultTitle")
                          : t("deleteTitle")
                      }
                      onClick={() => setDeleting(fw)}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                {fw.chunks.length > 0 && (
                  <div className="border-t bg-muted/20">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [fw.id]: !prev[fw.id],
                        }))
                      }
                      className="flex w-full cursor-pointer items-center gap-2 px-4 py-2 text-left text-xs font-medium text-muted-foreground outline-none transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <ChevronRight
                        className={`size-3.5 transition-transform motion-reduce:transition-none ${
                          expanded ? "rotate-90" : ""
                        }`}
                        aria-hidden="true"
                      />
                      {expanded
                        ? t("hideChunks")
                        : t("inspectChunks", { count: fw.chunks.length })}
                    </button>

                    {expanded && (
                      <div className="space-y-2 border-t px-4 py-3">
                        {fw.chunks.map((ch) => (
                          <div
                            key={ch.id}
                            className="space-y-1.5 rounded-xl bg-muted p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground">
                                #{ch.chunk_index + 1} · {ch.section_title}
                              </span>
                              {ch.difficulty_hint && (
                                <Badge
                                  variant="outline"
                                  className={`h-5 px-2 text-xs capitalize ${DIFFICULTY_BADGE_CLASS[ch.difficulty_hint]}`}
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
                                    className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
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
        onOpenChange={(open) => !open && !savingEditor && setEditorOpen(false)}
      >
        <DialogContent className="flex h-[min(42rem,88dvh)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl motion-reduce:animate-none">
          <DialogHeader className="border-b px-6 py-4">
            <DialogTitle className="text-lg font-bold">
              {editing
                ? t("editor.editTitle", { name: editing.name })
                : t("editor.createTitle")}
            </DialogTitle>
            <DialogDescription>{t("editor.description")}</DialogDescription>
          </DialogHeader>

          <form
            id="framework-editor-form"
            onSubmit={handleSave}
            className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="fw-name">{t("editor.nameLabel")}</Label>
                <Input
                  id="fw-name"
                  required
                  value={name}
                  placeholder={t("editor.namePlaceholder")}
                  disabled={savingEditor}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fw-source">{t("editor.sourceLabel")}</Label>
                <Input
                  id="fw-source"
                  value={sourceUrl}
                  placeholder={t("editor.sourcePlaceholder")}
                  disabled={savingEditor}
                  onChange={(e) => setSourceUrl(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fw-desc">{t("editor.descLabel")}</Label>
              <Input
                id="fw-desc"
                value={description}
                placeholder={t("editor.descPlaceholder")}
                disabled={savingEditor}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fw-content">{t("editor.contentLabel")}</Label>
              <Textarea
                id="fw-content"
                required
                rows={12}
                className="font-mono text-xs leading-relaxed"
                value={rawContent}
                disabled={savingEditor}
                onChange={(e) => setRawContent(e.target.value)}
              />
            </div>
          </form>

          <DialogFooter className="mx-0 mb-0 shrink-0 gap-2.5 border-t bg-muted/30 px-6 py-4 sm:gap-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={savingEditor}
              onClick={() => setEditorOpen(false)}
            >
              {t("editor.cancel")}
            </Button>
            <Button
              type="submit"
              form="framework-editor-form"
              disabled={savingEditor}
            >
              {savingEditor && (
                <LoaderCircle
                  className="mr-1.5 size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              )}
              {savingEditor
                ? t("editor.saving")
                : editing
                  ? t("editor.saveEdit")
                  : t("editor.saveCreate")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) =>
          !open && !deleteMut.isPending && setDeleting(null)
        }
      >
        <DialogContent className="sm:max-w-md motion-reduce:animate-none">
          <DialogHeader>
            <DialogTitle>{t("deleteDialog.title")}</DialogTitle>
            <DialogDescription>
              {deleting
                ? t("deleteDialog.description", {
                    name: deleting.name,
                    count: deleting.chunk_count,
                  })
                : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={deleteMut.isPending}
              onClick={() => setDeleting(null)}
            >
              {t("deleteDialog.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMut.isPending}
              onClick={() => {
                if (!deleting || deleteMut.isPending) return;
                deleteMut.mutate(deleting.id);
              }}
            >
              {deleteMut.isPending && (
                <LoaderCircle
                  className="mr-1.5 size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              )}
              {deleteMut.isPending
                ? t("deleteDialog.deleting")
                : t("deleteDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
