import type { ReactNode } from "react";
import { PageHeader } from "@/components/layout/page-header";

// One heading per step, in the workspace's header: the section tile, the title, one line of help and
// what is being set up. The wizard navigation above it says where the step sits.
export function SetupHeader({
  context,
  title,
  description,
}: {
  context?: string;
  title: string;
  description?: ReactNode;
}) {
  return (
    <PageHeader
      title={title}
      meta={
        context ? (
          <span className="font-medium text-foreground [overflow-wrap:anywhere]">
            {context}
          </span>
        ) : undefined
      }
      description={description}
    />
  );
}
