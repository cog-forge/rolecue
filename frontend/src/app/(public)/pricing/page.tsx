import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PricingPage } from "@/features/marketing/components/pricing-page";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.pages");
  return { title: t("pricing"), description: t("pricingIntro") };
}
export default function Page() {
  return <PricingPage />;
}
