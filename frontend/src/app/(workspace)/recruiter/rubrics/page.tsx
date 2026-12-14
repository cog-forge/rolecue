import { SectionTabs } from "@/features/recruiter/navigation/components/section-tabs";
import { RubricLibrary } from "@/features/rubrics/components/rubric-library";
export default function RubricsPage() {
  return (
    <>
      <SectionTabs section="library" />
      <RubricLibrary role="recruiter" />
    </>
  );
}
