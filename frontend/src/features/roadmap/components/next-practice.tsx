"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getInterviewSession } from "@/features/interview-setup/api/start-session";
import { setupHref } from "@/features/interview-setup/lib/setup-params";
import { nextPracticeTopic } from "../lib/next-practice";
import { useRoadmap } from "../lib/use-roadmap";

/** The way on from a report: the topic the roadmap puts next, or the whole role when there is none. */
export function NextPractice({ sessionId }: { sessionId: string }) {
  const t = useTranslations("candidate.roadmap");
  const user = useSessionUser();
  // The same queries as the session's roadmap result further down, so nothing is asked twice.
  const session = useQuery({
    queryKey: ["roadmap-session", user.id, sessionId],
    queryFn: ({ signal }) => getInterviewSession(sessionId, signal),
    retry: false,
  });
  const profileId = session.data?.role_profile_id ?? "";
  const roadmap = useRoadmap(user.id, profileId);
  if (session.isSuccess && !profileId) return null;
  const settled = session.isError || roadmap.isSuccess || roadmap.isError;
  const topic =
    roadmap.data?.generation_status === "ready"
      ? nextPracticeTopic(roadmap.data)
      : null;
  return (
    // The row keeps its height while the topic loads, so the scores under it do not jump.
    <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
      {settled && (
        <>
          <Button asChild>
            <Link
              href={
                profileId
                  ? setupHref(routes.interviews.new.interviewer, {
                      roleProfileId: profileId,
                      focusItemId: topic?.id,
                    })
                  : routes.interviews.new.setup
              }
            >
              {t(topic ? "practiceTopic" : "practiceGeneral")}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
          {topic && (
            <p className="min-w-0 text-sm font-medium wrap-anywhere">
              {topic.title}
            </p>
          )}
        </>
      )}
    </div>
  );
}
