import { Suspense } from "react";
import { QuestionBankWorkspace } from "@/features/recruiter/question-bank-v2/components/question-bank-workspace";

export default function RecruiterQuestionBankPage() {
  // useSearchParams (shareable filters in the URL) needs a Suspense boundary.
  return (
    <Suspense>
      <QuestionBankWorkspace />
    </Suspense>
  );
}
