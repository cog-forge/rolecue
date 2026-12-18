"use client";
import { readFieldIssues } from "@/lib/forms/server-field-errors";
import { QuotaDialog } from "@/features/quota/quota-dialog";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  FlaskConical,
  LoaderCircle,
  MessageSquareQuote,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { previewAnswer } from "../api/knowledge";
import { MAX_QUESTION_CHARS } from "../schemas/knowledge-schema";
import { SourceBadge } from "./knowledge-badges";

const reasons = [
  "redirect",
  "low_relevance",
  "not_answerable",
  "invalid_output",
  "provider_error",
  "budget",
] as const;
type Reason = (typeof reasons)[number];
const isReason = (value: string | undefined): value is Reason =>
  reasons.includes(value as Reason);

// The Recruiter's "Test it" box: the same pipeline a recruitment session runs, on this posting's documents. It shows
// what a Candidate would hear, where it came from and the passages it cited. Nothing is stored.
export function AnswerPreview({ postingId }: { postingId: string }) {
  const t = useTranslations("recruiter.knowledge.preview");
  const reasonT = useTranslations("recruiter.knowledge.reason");
  const errorsT = useTranslations("errors");
  const [question, setQuestion] = useState("");
  const ask = useMutation({
    mutationFn: (q: string) => previewAnswer(postingId, q),
  });
  const trimmed = question.trim();
  const result = ask.data;
  // A refused question is announced under the box and linked to it.
  const questionRefused =
    ask.isError &&
    readFieldIssues(ask.error).some((issue) => issue.field === "question");

  return (
    <Card className="rounded-xl">
      <CardHeader className="space-y-1">
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="bg-brand-primary/10 text-brand-primary-ink inline-flex size-7 items-center justify-center rounded-md">
            <FlaskConical aria-hidden className="size-4" />
          </span>
          {t("title")}
        </CardTitle>
        <p className="text-muted-foreground text-sm">{t("description")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (trimmed) ask.mutate(trimmed);
          }}
        >
          <Textarea
            value={question}
            maxLength={MAX_QUESTION_CHARS}
            rows={2}
            placeholder={t("placeholder")}
            aria-label={t("title")}
            aria-invalid={questionRefused || undefined}
            aria-describedby={
              questionRefused ? "knowledge-preview-error" : undefined
            }
            onChange={(event) => setQuestion(event.target.value)}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground text-xs tabular-nums">
              {question.length}/{MAX_QUESTION_CHARS}
            </span>
            <Button
              type="submit"
              className="cursor-pointer"
              disabled={!trimmed || ask.isPending}
            >
              {ask.isPending ? (
                <LoaderCircle
                  aria-hidden
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              ) : (
                <Send aria-hidden className="size-4" />
              )}
              {ask.isPending ? t("asking") : t("ask")}
            </Button>
          </div>
        </form>
        <div aria-live="polite" className="min-h-24">
          {ask.isError && (
            <p
              id="knowledge-preview-error"
              role="alert"
              className="text-destructive text-sm"
            >
              {apiErrorMessage(errorsT, ask.error, t("error"))}
            </p>
          )}
          {result && (
            <div className="space-y-3 rounded-xl border p-4">
              <div className="flex flex-wrap items-center gap-2">
                <SourceBadge source={result.source} />
                {result.fixed_reason === "budget" && <QuotaDialog />}
                {isReason(result.fixed_reason) && (
                  <span className="text-muted-foreground text-xs">
                    {reasonT(result.fixed_reason)}
                  </span>
                )}
              </div>
              <p className="flex gap-2 text-sm leading-relaxed">
                <MessageSquareQuote
                  aria-hidden
                  className="text-brand-primary-ink mt-0.5 size-4 shrink-0"
                />
                <span>{result.text}</span>
              </p>
              {result.citations.length > 0 && (
                <div className="space-y-2">
                  <p className="text-muted-foreground text-xs font-medium">
                    {t("citations")}
                  </p>
                  {result.citations.map((c, i) => (
                    <blockquote
                      key={i}
                      className="bg-muted/40 rounded-lg p-3 text-xs leading-relaxed"
                    >
                      <p className="mb-1 font-medium">
                        {c.document_title}
                        {c.section_title && <> · {c.section_title}</>}
                      </p>
                      <p className="text-muted-foreground line-clamp-4">
                        {c.content}
                      </p>
                    </blockquote>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
