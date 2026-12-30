import { Suspense } from "react";
import { AdminInterviewSessions } from "@/features/admin/interviews/components/admin-interview-sessions";

export default function Page() {
  return (
    <Suspense>
      <AdminInterviewSessions />
    </Suspense>
  );
}
