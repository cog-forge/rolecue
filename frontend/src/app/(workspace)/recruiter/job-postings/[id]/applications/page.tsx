import { PostingApplicationTabs } from "@/features/recruiter/job-postings/components/posting-application-tabs";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PostingApplicationTabs postingId={id} view="applications" />;
}
