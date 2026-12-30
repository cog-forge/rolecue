"use client";

import { useQuery } from "@tanstack/react-query";
import { routes } from "@/config/routes";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { getGradeBands, gradeBandKeys } from "../api/grade-bands";
import { DEFAULT_GRADE_BANDS } from "../utils/grade-bands";
import { GradeColoursContext } from "./grade-bands-context";

/**
 * Loads the signed-in Recruiter's saved grading colour bands and provides them to
 * `GradePoints` / `GradedQuestionList`. While the recruiter's bands are still
 * loading, `bands` is empty so points do not flash the default colours; on error
 * (or for non-recruiters) it falls back to `DEFAULT_GRADE_BANDS`.
 */
export function GradeColoursProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = useSessionUser();
  const isRecruiter = user.role === "recruiter";
  const chosen = useQuery({
    queryKey: gradeBandKeys.mine(user.id),
    queryFn: ({ signal }) => getGradeBands(signal),
    enabled: isRecruiter,
    retry: false,
  });

  const bands = isRecruiter
    ? chosen.isPending
      ? []
      : (chosen.data?.bands ?? DEFAULT_GRADE_BANDS)
    : DEFAULT_GRADE_BANDS;

  return (
    <GradeColoursContext.Provider
      value={{
        bands,
        editHref: isRecruiter
          ? `${routes.recruiter.questionBankSettings}?tab=grades`
          : null,
      }}
    >
      {children}
    </GradeColoursContext.Provider>
  );
}
