import { ErrorState } from "@/components/ui/error-state";
import type { ReactNode } from "react";
import { CircleAlert, Info, Lock, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

type Tone = "info" | "warning" | "danger" | "locked";

const toneClass: Record<Tone, string> = {
  info: "bg-brand-secondary/60",
  warning: "bg-tone-sun-soft",
  danger: "bg-tone-rose-soft",
  locked: "bg-muted",
};
const iconClass: Record<Tone, string> = {
  info: "text-rolecue-brand",
  warning: "text-tone-sun",
  danger: "text-destructive",
  locked: "text-muted-foreground",
};
const icons = {
  info: Info,
  warning: TriangleAlert,
  danger: CircleAlert,
  locked: Lock,
};

// A tinted panel for state the Recruiter must notice: the tone comes with an icon and words, never
// colour alone.
export function Notice({
  tone,
  title,
  children,
  role,
  className,
}: {
  tone: Tone;
  title?: string;
  children?: ReactNode;
  role?: "status" | "alert";
  className?: string;
}) {
  if (role === "alert" && (tone === "danger" || tone === "locked"))
    return (
      <ErrorState title={title} description="" className={className}>
        {children}
      </ErrorState>
    );
  const Icon = icons[tone];
  return (
    <div
      role={role}
      className={cn(
        "flex gap-3 rounded-xl px-4 py-3 text-sm leading-relaxed",
        toneClass[tone],
        className,
      )}
    >
      <Icon
        className={cn("mt-0.5 size-4 shrink-0", iconClass[tone])}
        aria-hidden
      />
      <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
        {title && <h2 className="font-bold">{title}</h2>}
        {children}
      </div>
    </div>
  );
}
