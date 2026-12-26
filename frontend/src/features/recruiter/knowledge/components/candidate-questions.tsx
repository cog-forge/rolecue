"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { FileText, MessagesSquare } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getCandidateQuestions, knowledgeKeys } from "../api/knowledge";
import { SourceBadge } from "./knowledge-badges";

// What the Candidate asked at the end of the interview, for the Recruiter only. Never scored. Hidden when the
// interview had no reverse-question phase, and when the read fails (it is supplementary to the result).
export function CandidateQuestions({
  postingId,
  applicationId,
}: {
  postingId: string;
  applicationId: string;
}) {
  const t = useTranslations("recruiter.knowledge.results");
  const user = useSessionUser();
  const questions = useQuery({
    queryKey: knowledgeKeys.questions(user.id, postingId, applicationId),
    queryFn: ({ signal }) =>
      getCandidateQuestions(postingId, applicationId, signal),
    staleTime: 60_000,
  });
  if (!questions.data || questions.data.length === 0) return null;
  return (
    <Card className="">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="bg-brand-primary/10 text-brand-primary-ink inline-flex size-7 items-center justify-center rounded-md">
            <MessagesSquare aria-hidden className="size-4" />
          </span>
          {t("title")}
          <span className="bg-muted text-muted-foreground ml-auto rounded-full px-2.5 py-0.5 text-xs font-medium">
            {t("notScored")}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-4">
          {questions.data.map((q, i) => (
            <li
              key={i}
              className="space-y-2 rounded-2xl p-4 bg-card shadow-card ring-1 ring-border/70"
            >
              <p className="font-medium">{q.question}</p>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {q.reply}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <SourceBadge source={q.source} />
                {q.documents.map((title) => (
                  <span
                    key={title}
                    className="bg-muted inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs"
                  >
                    <FileText aria-hidden className="size-3" />
                    {title}
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
