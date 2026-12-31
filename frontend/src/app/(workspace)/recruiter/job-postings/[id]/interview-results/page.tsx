import { redirect } from "next/navigation";
import {
  interviewResultHref,
  parseInterviewResultFilters,
  parseSelectedApplication,
  type SearchParams,
} from "@/features/recruiter/applications/utils/application-filters";
import { PostingApplicationTabs } from "@/features/recruiter/job-postings/components/posting-application-tabs";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const search = await searchParams;
  const filters = parseInterviewResultFilters({ ...search, posting: id });
  const selected = parseSelectedApplication(
    typeof search.application === "string" ? search.application : null,
  );

  // An old link that named an Application still opens it; otherwise the list shows inside the posting.
  if (selected) redirect(interviewResultHref(id, selected, filters));
  return <PostingApplicationTabs postingId={id} view="interview-results" />;
}
