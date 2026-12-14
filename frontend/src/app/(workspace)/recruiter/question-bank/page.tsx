import { Suspense } from "react";
import { SectionTabs } from "@/features/recruiter/navigation/components/section-tabs";
import { QuestionBankWorkspace } from "@/features/recruiter/question-bank-v2/components/question-bank-workspace";

export default function RecruiterQuestionBankPage() {
  // useSearchParams (shareable filters in the URL) needs a Suspense boundary.
  return (
    <>
      <SectionTabs section="library" />
      <Suspense>
        <QuestionBankWorkspace />
      </Suspense>
    </>
  );
}
