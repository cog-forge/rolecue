import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// The frame of every dashboard widget: a title, an optional action, then the body.
export function OverviewCard({
  title,
  description,
  action,
  children,
  className,
  id,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("min-w-0", className)}>
      <Card className="h-full gap-5 rounded-xl py-5 shadow-none [--card-spacing:--spacing(5)] sm:py-6 sm:[--card-spacing:--spacing(6)]">
        <div className="flex flex-wrap items-start justify-between gap-3 px-(--card-spacing)">
          <div className="min-w-0 space-y-1">
            <h2 id={id} className="text-base font-semibold">
              {title}
            </h2>
            {description && (
              <p className="text-sm text-muted-foreground">{description}</p>
            )}
          </div>
          {action}
        </div>
        <div className="min-w-0 flex-1 px-(--card-spacing)">{children}</div>
      </Card>
    </section>
  );
}
