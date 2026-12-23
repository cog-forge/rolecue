import { SectionTabs } from "@/features/recruiter/navigation/components/section-tabs";
import { RubricLibrary } from "@/features/rubrics/components/rubric-library";
export default function RubricsPage() {
  return (
    <RubricLibrary
      role="recruiter"
      sectionTabs={<SectionTabs section="library" />}
    />
  );
}
