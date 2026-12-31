"use client";

import { Suspense } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import {
  ApplicationResults,
  ApplicationToolbar,
} from "@/features/recruiter/applications/components/application-list";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { getPosting, jobPostingKeys } from "../api/job-postings";
import { PostingProgress } from "./posting-progress";
import { PostingTabs } from "./posting-tabs";

// The Applications and Interview Results tabs of one posting, under the same header and tabs as the rest
// of the posting instead of jumping to the lists across all postings.
export function PostingApplicationTabs({
  postingId,
  view,
}: {
  postingId: string;
  view: "applications" | "interview-results";
}) {
  const t = useTranslations("recruiter.postings.tabs");
  const errorMessage = useApiErrorMessage();
  const user = useSessionUser();
  const router = useRouter();
  const posting = useQuery({
    queryKey: jobPostingKeys.detail(user.id, postingId),
    queryFn: ({ signal }) => getPosting(postingId, signal),
    staleTime: 15_000,
    retry: false,
  });

  if (posting.isError)
    return (
      <ErrorState
        description={errorMessage(posting.error)}
        onRetry={() => void posting.refetch()}
      />
    );
  if (!posting.data) return <Skeleton className="h-64 rounded-xl" />;

  return (
    <section className="w-full space-y-6">
      <PageHeader
        back={{ href: routes.recruiter.jobPostings, label: t("back") }}
        title={posting.data.title}
      />
      <PostingProgress posting={posting.data} postingId={postingId} />
      <PostingTabs
        postingId={postingId}
        active={view}
        status={posting.data.status}
      />
      <Suspense>
        {view === "applications" ? (
          <div className="space-y-4">
            <ApplicationToolbar postingId={postingId} />
            <ApplicationResults
              postingId={postingId}
              onOpen={(application) =>
                router.push(
                  routes.recruiter.application(postingId, application.id),
                )
              }
            />
          </div>
        ) : (
          <div className="space-y-4">
            <ApplicationToolbar interviewResults />
            <ApplicationResults
              interviewResults
              onOpen={(application) =>
                router.push(
                  routes.recruiter.interviewResult(postingId, application.id),
                )
              }
            />
          </div>
        )}
      </Suspense>
    </section>
  );
}
