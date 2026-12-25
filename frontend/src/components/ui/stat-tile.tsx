import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// A small figure inside a card: a tinted ground instead of a second outline, so a card never holds
// another card. Put a group of them in a <dl>.
export function StatTile({
  label,
  value,
  note,
  aside,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  /** Beside the figure, such as how it moved. */
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-1 rounded-xl bg-muted p-4", className)}>
      <dt className="text-xs leading-snug text-muted-foreground">{label}</dt>
      <dd className="space-y-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-heading text-2xl leading-tight font-bold tabular-nums [overflow-wrap:anywhere]">
            {value}
          </span>
          {aside}
        </span>
        {note && (
          <span className="block text-xs text-muted-foreground">{note}</span>
        )}
      </dd>
    </div>
  );
}
