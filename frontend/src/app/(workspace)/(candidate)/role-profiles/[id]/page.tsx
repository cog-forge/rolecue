import { RoleProfileDetail } from "@/features/role-profile/components/role-profile-detail";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { id } = await params;
  const { from } = await searchParams;
  return (
    <RoleProfileDetail key={id} id={id} forPractice={from === "practice"} />
  );
}
