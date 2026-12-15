import { SectionTabs } from "@/features/recruiter/navigation/components/section-tabs";
import { DocumentLibrary } from "@/features/recruiter/knowledge/components/document-library";

export default function Page() {
  return (
    <>
      <SectionTabs section="library" />
      <DocumentLibrary />
    </>
  );
}
