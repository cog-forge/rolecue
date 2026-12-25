import type { ReactNode } from "react";

// One heading per step, in the workspace's header grammar (accent context line, title, one line
// of help). The wizard navigation above it says where the step sits.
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
    <header className="space-y-3">
      {context && (
        <p className="text-xs font-semibold tracking-widest text-workspace-accent uppercase">
          {context}
        </p>
      )}
      <h1 className="text-3xl leading-tight font-extrabold text-balance [overflow-wrap:anywhere] sm:text-4xl sm:leading-tight">
        {title}
      </h1>
      {description && (
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
    </header>
  );
}
