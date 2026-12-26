import { LoaderCircle } from "lucide-react";

export function RoleAnalysisStatus({ children }: { children: string | null }) {
  return (
    <div role="status">
      {children && (
        <div className="flex items-start gap-3 rounded-xl bg-rolecue-brand/6 p-3.5 text-sm leading-snug motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-(--duration-fast)">
          <span
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-rolecue-brand/10 text-rolecue-brand"
            aria-hidden="true"
          >
            <LoaderCircle className="size-4 motion-safe:animate-spin" />
          </span>
          <p className="self-center font-medium">{children}</p>
        </div>
      )}
    </div>
  );
}
