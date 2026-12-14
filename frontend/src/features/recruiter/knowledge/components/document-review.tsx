"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { CheckCircle2, LoaderCircle, TextQuote } from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getPassages, knowledgeKeys } from "../api/knowledge";
import type { KnowledgeDocument } from "../schemas/knowledge-schema";
import { StatusBadge } from "./knowledge-badges";

// The passages a document was split into, in a fixed-size popup: what the interviewer may answer from. A document
// waiting for review is approved here ("Use for interviews").
export function DocumentReview({
  document,
  onClose,
  onApprove,
  approving,
}: {
  document: KnowledgeDocument | null;
  onClose: () => void;
  onApprove: (document: KnowledgeDocument) => void;
  approving: boolean;
}) {
  const t = useTranslations("recruiter.knowledge.review");
  const user = useSessionUser();
  const passages = useQuery({
    queryKey: knowledgeKeys.passages(user.id, document?.id ?? ""),
    queryFn: ({ signal }) => getPassages(document!.id, signal),
    enabled: document !== null,
    staleTime: 60_000,
  });
  return (
    <Dialog
      open={document !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent className="flex h-[min(42rem,88dvh)] w-[min(48rem,92vw)] max-w-none flex-col gap-0 p-0 sm:max-w-none">
        <DialogHeader className="space-y-2 border-b px-6 py-4">
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <DialogTitle className="truncate">{document?.title}</DialogTitle>
            {document && <StatusBadge status={document.status} />}
          </div>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
          {passages.isPending && (
            <div role="status" className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-24 rounded-xl" />
              ))}
            </div>
          )}
          {passages.data?.length === 0 && (
            <p className="text-muted-foreground text-sm">{t("empty")}</p>
          )}
          {passages.data?.map((p) => (
            <section
              key={p.id}
              className="bg-card rounded-xl border p-4 shadow-sm"
            >
              <h3 className="mb-2 flex items-center gap-2 text-sm font-medium">
                <span className="bg-brand-primary/10 text-brand-primary-ink inline-flex size-6 items-center justify-center rounded-md">
                  <TextQuote aria-hidden className="size-3.5" />
                </span>
                <span className="tabular-nums text-muted-foreground">
                  #{p.ordinal}
                </span>
                {p.section_title && (
                  <span className="truncate">{p.section_title}</span>
                )}
              </h3>
              <p className="text-sm leading-relaxed whitespace-pre-line">
                {p.content}
              </p>
            </section>
          ))}
        </div>
        <DialogFooter className="border-t px-6 py-4">
          <DialogClose asChild>
            <Button variant="outline" className="cursor-pointer">
              {t("close")}
            </Button>
          </DialogClose>
          {document?.status === "review" && (
            <Button
              className="cursor-pointer"
              disabled={approving}
              onClick={() => onApprove(document)}
            >
              {approving ? (
                <LoaderCircle
                  aria-hidden
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              ) : (
                <CheckCircle2 aria-hidden className="size-4" />
              )}
              {approving ? t("approving") : t("approve")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
