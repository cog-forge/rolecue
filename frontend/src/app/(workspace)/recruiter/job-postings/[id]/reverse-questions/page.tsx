import { PostingReverseQuestions } from "@/features/recruiter/knowledge/components/posting-reverse-questions";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PostingReverseQuestions postingId={id} />;
}
