"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "goey-toast";
import { FileText, LoaderCircle, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { Notice } from "@/features/recruiter/job-postings/components/notice";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { cn } from "@/lib/utils";
import {
  getPostingDocuments,
  knowledgeKeys,
  listDocuments,
  setPostingDocuments,
} from "../api/knowledge";

// The documents one posting answers reverse questions from. Selection is explicit: a document added to the library
// later is never used by a posting until it is ticked here.
export function PostingDocuments({ postingId }: { postingId: string }) {
  const t = useTranslations("recruiter.knowledge.posting");
  const errorsT = useTranslations("errors");
  const user = useSessionUser();
  const cache = useQueryClient();
  const library = useQuery({
    queryKey: knowledgeKeys.documents(user.id),
    queryFn: ({ signal }) => listDocuments(signal),
  });
  const linked = useQuery({
    queryKey: knowledgeKeys.posting(user.id, postingId),
    queryFn: ({ signal }) => getPostingDocuments(postingId, signal),
  });
  // The Recruiter's unsaved ticks; null means "as saved".
  const [draft, setDraft] = useState<string[] | null>(null);
  const saved = linked.data?.map((d) => d.id);

  const save = useMutation({
    mutationFn: (ids: string[]) => setPostingDocuments(postingId, ids),
    onSuccess: (docs) => {
      gooeyToast.success(t("saved"));
      cache.setQueryData(knowledgeKeys.posting(user.id, postingId), docs);
      setDraft(null);
      void cache.invalidateQueries({
        queryKey: knowledgeKeys.documents(user.id),
      });
    },
    onError: (error) =>
      gooeyToast.error(apiErrorMessage(errorsT, error, t("loadError"))),
  });

  const active = (library.data ?? []).filter((d) => d.status === "active");
  const chosen = draft ?? saved ?? [];
  const dirty =
    saved !== undefined &&
    [...chosen].sort().join() !== [...saved].sort().join();
  const toggle = (id: string, on: boolean) => {
    const list = chosen.filter((x) => x !== id);
    setDraft(on ? [...list, id] : list);
  };

  return (
    <Card className="rounded-xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="bg-brand-primary/10 text-brand-primary-ink inline-flex size-7 items-center justify-center rounded-md">
            <FileText aria-hidden className="size-4" />
          </span>
          {t("documents")}
          {saved && (
            <span className="bg-brand-primary/10 text-brand-primary-ink ml-auto rounded-full px-2.5 py-0.5 text-xs tabular-nums">
              {chosen.length}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="min-h-40 space-y-4">
        {(library.isPending || linked.isPending) && (
          <div role="status" className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 rounded-md" />
            ))}
          </div>
        )}
        {(library.isError || linked.isError) && (
          <ErrorState
            variant="inline"
            title={t("loadError")}
            onRetry={() => {
              void library.refetch();
              void linked.refetch();
            }}
          />
        )}
        {library.data && linked.data && active.length === 0 && (
          <EmptyState
            variant="dashed"
            icons={[FileText]}
            title={t("none")}
            action={{
              label: t("openLibrary"),
              href: routes.recruiter.knowledge,
            }}
          />
        )}
        {library.data && linked.data && active.length > 0 && (
          <>
            <ul className="space-y-1">
              {active.map((doc) => {
                const id = `posting-doc-${doc.id}`;
                const on = chosen.includes(doc.id);
                return (
                  <li
                    key={doc.id}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-md px-3 transition-colors duration-150",
                      on ? "bg-brand-primary/10" : "hover:bg-muted/50",
                    )}
                  >
                    <Checkbox
                      id={id}
                      checked={on}
                      onCheckedChange={(value) =>
                        toggle(doc.id, value === true)
                      }
                    />
                    <Label
                      htmlFor={id}
                      className="min-w-0 flex-1 cursor-pointer truncate py-3"
                      title={doc.title}
                    >
                      {doc.title}
                    </Label>
                  </li>
                );
              })}
            </ul>
            {chosen.length === 0 && (
              <Notice tone="warning">{t("noneSelected")}</Notice>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Link
                href={routes.recruiter.knowledge}
                className="text-brand-primary-ink text-sm underline-offset-4 hover:underline"
              >
                {t("openLibrary")}
              </Link>
              <Button
                className="cursor-pointer"
                disabled={!dirty || save.isPending}
                onClick={() => save.mutate(chosen)}
              >
                {save.isPending ? (
                  <LoaderCircle
                    aria-hidden
                    className="size-4 animate-spin motion-reduce:animate-none"
                  />
                ) : (
                  <Save aria-hidden className="size-4" />
                )}
                {save.isPending ? t("saving") : t("save")}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
