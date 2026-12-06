import { redirect } from "next/navigation";
import {
  interviewResultHref,
  interviewResultsHref,
  parseInterviewResultFilters,
  parseSelectedApplication,
  type SearchParams,
} from "@/features/recruiter/applications/utils/application-filters";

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

  redirect(
    selected
      ? interviewResultHref(id, selected, filters)
      : interviewResultsHref(filters),
  );
}
