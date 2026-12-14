import { SectionTabs } from "@/features/recruiter/navigation/components/section-tabs";
import { InterviewResults } from "@/features/recruiter/applications/components/interview-results";

export default function Page() {
  return (
    <>
      <SectionTabs section="candidates" />
      <InterviewResults />
    </>
  );
}
