import { QuestionPage } from "@/features/recruiter/question-bank-v2/components/question-page";

export default async function Page({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  return <QuestionPage questionRef={decodeURIComponent(key)} />;
}
