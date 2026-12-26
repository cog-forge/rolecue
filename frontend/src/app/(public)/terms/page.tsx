import {
  LegalPage,
  legalMetadata,
} from "@/features/marketing/components/legal-page";

export const generateMetadata = () => legalMetadata("terms");

export default function Page() {
  return <LegalPage kind="terms" />;
}
