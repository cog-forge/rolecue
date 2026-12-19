import { QuietPagesProvider } from "@/components/layout/page-description";
import { RoleGate } from "@/features/auth/components/role-gate";

export default function RecruiterLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleGate role="recruiter">
      <QuietPagesProvider>{children}</QuietPagesProvider>
    </RoleGate>
  );
}
