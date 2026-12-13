"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import {
  Eye,
  FileText,
  LoaderCircle,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/layout/page-header";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { cn } from "@/lib/utils";
import {
  approveDocument,
  deleteDocument,
  knowledgeKeys,
  listDocuments,
  retryDocument,
  uploadDocument,
} from "../api/knowledge";
import {
  ACCEPTED_DOCUMENTS,
  failureReasonSchema,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENTS,
  type FailureReason,
  type KnowledgeDocument,
} from "../schemas/knowledge-schema";
import { DocumentReview } from "./document-review";
import { StatusBadge } from "./knowledge-badges";

const isFailure = (value: string | undefined): value is FailureReason =>
  failureReasonSchema.safeParse(value).success;

// The Recruiter's library of interview documents (KAN-416). Each upload is processed in the background, reviewed
// passage by passage, and approved before any posting can answer from it. The list polls while a document is
// still processing; new uploads appear at the top because the server lists newest first and never re-sorts.
export function DocumentLibrary() {
  const t = useTranslations("recruiter.knowledge.library");
  const errorsT = useTranslations("errors");
  const user = useSessionUser();
  const cache = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [reviewing, setReviewing] = useState<KnowledgeDocument | null>(null);
  const [deleting, setDeleting] = useState<KnowledgeDocument | null>(null);
  const key = knowledgeKeys.documents(user.id);

  const documents = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => listDocuments(signal),
    refetchInterval: (query) =>
      query.state.data?.some((d) => d.status === "processing") ? 4_000 : false,
  });
  const refresh = () =>
    void cache.invalidateQueries({ queryKey: knowledgeKeys.all(user.id) });
  const fail = (fallback: string) => (error: unknown) =>
    gooeyToast.error(apiErrorMessage(errorsT, error, fallback));

  const upload = useMutation({
    mutationFn: (file: File) => uploadDocument(file),
    onSuccess: () => {
      gooeyToast.success(t("toast.uploaded"));
      refresh();
    },
    onError: fail(t("loadError")),
  });
  const approve = useMutation({
    mutationFn: (doc: KnowledgeDocument) => approveDocument(doc.id),
    onSuccess: () => {
      gooeyToast.success(t("toast.approved"));
      setReviewing(null);
      refresh();
    },
    onError: fail(t("loadError")),
  });
  const retry = useMutation({
    mutationFn: (doc: KnowledgeDocument) => retryDocument(doc.id),
    onSuccess: () => {
      gooeyToast.success(t("toast.retried"));
      refresh();
    },
    onError: fail(t("loadError")),
  });
  const remove = useMutation({
    mutationFn: (doc: KnowledgeDocument) => deleteDocument(doc.id),
    onSuccess: () => {
      gooeyToast.success(t("toast.deleted"));
      setDeleting(null);
      refresh();
    },
    onError: fail(t("loadError")),
  });

  const count = documents.data?.length ?? 0;
  const full = count >= MAX_DOCUMENTS;
  const choose = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_DOCUMENT_BYTES) {
      gooeyToast.error(t("upload.tooLarge"));
      return;
    }
    upload.mutate(file);
  };

  const uploadButton = (
    <Button
      className="cursor-pointer"
      disabled={upload.isPending || full}
      title={full ? t("upload.full") : undefined}
      onClick={() => input.current?.click()}
    >
      {upload.isPending ? (
        <LoaderCircle
          aria-hidden
          className="size-4 animate-spin motion-reduce:animate-none"
        />
      ) : (
        <Upload aria-hidden className="size-4" />
      )}
      {upload.isPending ? t("upload.uploading") : t("upload.browse")}
    </Button>
  );

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        meta={
          documents.data && (
            <span className="bg-brand-primary/10 text-brand-primary-ink rounded-full px-3 py-1 text-sm font-medium tabular-nums">
              {t("count", { count, max: MAX_DOCUMENTS })}
            </span>
          )
        }
      />
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_DOCUMENTS}
        className="hidden"
        aria-label={t("upload.title")}
        onChange={(event) => {
          choose(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <div className="bg-card flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed p-5">
        <div className="space-y-1">
          <p className="font-medium">{t("upload.title")}</p>
          <p className="text-muted-foreground text-sm">
            {full ? t("upload.full") : t("upload.description")}
          </p>
        </div>
        {uploadButton}
      </div>

      {documents.isPending && (
        <div role="status" className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      )}
      {documents.isError && (
        <ErrorState
          title={t("loadError")}
          onRetry={() => void documents.refetch()}
          isRetrying={documents.isFetching}
        />
      )}
      {documents.data?.length === 0 && (
        <EmptyState
          variant="dashed"
          icons={[FileText]}
          title={t("empty.title")}
          description={t("empty.description")}
          action={{
            label: t("upload.browse"),
            icon: Upload,
            onClick: () => input.current?.click(),
          }}
        />
      )}
      {documents.data && documents.data.length > 0 && (
        <ul className="space-y-3">
          {documents.data.map((doc) => (
            <li
              key={doc.id}
              className="bg-card hover:bg-muted/40 flex flex-wrap items-center gap-4 rounded-xl border p-4 shadow-sm transition-colors duration-150"
            >
              <span className="bg-brand-primary/10 text-brand-primary-ink inline-flex size-10 shrink-0 items-center justify-center rounded-lg">
                <FileText aria-hidden className="size-5" />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate font-medium" title={doc.title}>
                    {doc.title}
                  </p>
                  <StatusBadge status={doc.status} />
                </div>
                <p
                  className="text-muted-foreground truncate text-xs tabular-nums"
                  title={doc.file_name}
                >
                  {doc.file_name}
                  {doc.status !== "failed" && doc.status !== "processing" && (
                    <> · {t("passages", { count: doc.passage_count })}</>
                  )}
                  {" · "}
                  {t("postings", { count: doc.posting_count })}
                </p>
                {doc.status === "failed" && isFailure(doc.failure_reason) && (
                  <p className="text-destructive text-sm">
                    {t(`failure.${doc.failure_reason}`)}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {(doc.status === "review" || doc.status === "active") && (
                  <Button
                    size="sm"
                    variant={doc.status === "review" ? "default" : "outline"}
                    className={cn(
                      "cursor-pointer",
                      doc.status === "active" &&
                        "text-brand-primary-ink border-brand-primary/30",
                    )}
                    onClick={() => setReviewing(doc)}
                  >
                    <Eye aria-hidden className="size-4" />
                    {t("actions.review")}
                  </Button>
                )}
                {doc.status === "failed" &&
                  doc.failure_reason === "provider_error" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="cursor-pointer"
                      disabled={retry.isPending}
                      onClick={() => retry.mutate(doc)}
                    >
                      <RotateCcw aria-hidden className="size-4" />
                      {t("actions.retry")}
                    </Button>
                  )}
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive border-destructive/30 hover:bg-destructive/10 cursor-pointer"
                  onClick={() => setDeleting(doc)}
                >
                  <Trash2 aria-hidden className="size-4" />
                  {t("actions.delete")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <DocumentReview
        document={reviewing}
        onClose={() => setReviewing(null)}
        onApprove={(doc) => approve.mutate(doc)}
        approving={approve.isPending}
      />
      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => !open && !remove.isPending && setDeleting(null)}
      >
        <DialogContent className="w-[min(30rem,92vw)]">
          <DialogHeader>
            <DialogTitle>{t("deleteDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("deleteDialog.description", { title: deleting?.title ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button
                variant="outline"
                className="cursor-pointer"
                disabled={remove.isPending}
              >
                {t("deleteDialog.cancel")}
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              className="cursor-pointer"
              disabled={remove.isPending}
              onClick={() => deleting && remove.mutate(deleting)}
            >
              {remove.isPending ? (
                <LoaderCircle
                  aria-hidden
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              ) : (
                <Trash2 aria-hidden className="size-4" />
              )}
              {t("deleteDialog.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
