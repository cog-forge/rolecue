import { Suspense } from "react";
import { BankSettings } from "@/features/recruiter/question-bank-v2/components/bank-settings";

export default function Page() {
  // The selected tab lives in the URL (?tab=status), which needs a Suspense boundary.
  return (
    <Suspense>
      <BankSettings />
    </Suspense>
  );
}
