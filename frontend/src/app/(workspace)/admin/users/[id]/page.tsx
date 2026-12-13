import { AccountDetailPage } from "@/features/admin/accounts/components/account-detail-page";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const { tab } = await searchParams;
  const initialTab =
    tab === "coins" || tab === "config" || tab === "history" || tab === "limits"
      ? tab
      : "overview";
  return <AccountDetailPage id={id} initialTab={initialTab} />;
}
