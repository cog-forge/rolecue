import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { accentBar } from "@/lib/accent";
import { InfoTip } from "@/components/ui/info-tip";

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
      <Card
        className={cn(
          "h-full gap-4 rounded-xl py-4 shadow-none [--card-spacing:--spacing(5)] sm:py-5 sm:[--card-spacing:--spacing(6)]",
          accentBar(title),
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 px-(--card-spacing)">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 id={id} className="text-base font-semibold">
              {title}
            </h2>
            {description && <InfoTip label={title}>{description}</InfoTip>}
          </div>
          {action}
        </div>
        <div className="min-w-0 flex-1 px-(--card-spacing)">{children}</div>
      </Card>
    </section>
  );
}
