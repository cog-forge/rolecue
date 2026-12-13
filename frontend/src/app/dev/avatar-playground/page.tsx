import { notFound } from "next/navigation";
import { SessionGate } from "@/features/auth/components/session-gate";
import { Playground } from "@/features/avatar/playground/playground";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ compare?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <SessionGate>
      <Playground compare={(await searchParams).compare === "1"} />
    </SessionGate>
  );
}
