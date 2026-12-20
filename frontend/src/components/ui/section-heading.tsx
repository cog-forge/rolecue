import type { ComponentType, ReactNode } from "react";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";

// The heading of a card or panel: a tinted icon chip, a short title, an (i) that carries the
// explanation on hover, and the panel's action on the right. One pattern for every admin screen so a
// section is recognisable at a glance and prose never sits under the title. "lg" is for the
// headings of a long page (a review, a detail screen) that a reader scans from the top.
export function SectionHeading({
  icon: Icon,
  title,
  hint,
  hintLabel,
  actions,
  level = 2,
  size = "md",
  id,
  className,
}: {
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: ReactNode;
  hint?: ReactNode;
  hintLabel?: string;
  actions?: ReactNode;
  level?: 2 | 3;
  size?: "md" | "lg";
  id?: string;
  className?: string;
}) {
  const Tag = level === 2 ? "h2" : "h3";
  const large = size === "lg";
  return (
    <div
      className={cn(
        "flex items-center gap-2.5",
        large ? "min-h-9" : "min-h-8",
        className,
      )}
    >
      {Icon && (
        <span
          aria-hidden
          className={cn(
            "grid shrink-0 place-items-center rounded-lg bg-rolecue-brand/10 text-rolecue-brand",
            large ? "size-9" : "size-8",
          )}
        >
          <Icon className={large ? "size-5" : "size-4"} aria-hidden />
        </span>
      )}
      <Tag
        id={id}
        className={cn(
          "min-w-0 truncate leading-tight font-semibold tracking-tight",
          large ? "text-lg" : "text-base",
        )}
      >
        {title}
      </Tag>
      {hint && (
        <InfoTip
          label={
            hintLabel ??
            `About ${typeof title === "string" ? title : "this section"}`
          }
        >
          {hint}
        </InfoTip>
      )}
      {actions && (
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}
