import { RoleProfileEntry } from "@/features/role-profile/components/role-profile-entry";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ job?: string | string[] }>;
}) {
  const { job } = await searchParams;
  return <RoleProfileEntry jobId={typeof job === "string" ? job : undefined} />;
}
