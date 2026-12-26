import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { IconTile, type IconTileTone } from "@/components/ui/icon-tile";
import { InfoTip } from "@/components/ui/info-tip";

// The frame of every dashboard widget: a title, an optional action, then the body.
export function OverviewCard({
  title,
  icon,
  iconTone,
  description,
  action,
  children,
  className,
  id,
}: {
  title: string;
  icon: LucideIcon;
  /** The pastel of the subject, from lib/tone.ts. */
  iconTone: IconTileTone;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("min-w-0", className)}>
      <Card className="h-full gap-4 rounded-3xl py-5 [--card-spacing:--spacing(5)] sm:py-6 sm:[--card-spacing:--spacing(6)]">
        <div className="flex flex-wrap items-start justify-between gap-3 px-(--card-spacing)">
          <div className="flex min-w-0 items-center gap-3">
            <IconTile icon={icon} tone={iconTone} />
            <h2 id={id} className="text-xl leading-tight font-bold">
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
