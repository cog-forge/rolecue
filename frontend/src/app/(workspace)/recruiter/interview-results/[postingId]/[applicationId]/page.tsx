import { InterviewResultDetail } from "@/features/recruiter/applications/components/interview-results";

export default async function Page({
  params,
}: {
  params: Promise<{ postingId: string; applicationId: string }>;
}) {
  const { postingId, applicationId } = await params;
  return (
    <InterviewResultDetail
      key={applicationId}
      postingId={postingId}
      applicationId={applicationId}
    />
  );
}
