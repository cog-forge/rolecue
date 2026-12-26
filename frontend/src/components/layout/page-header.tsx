import type { ReactNode, Ref } from "react";
import Link from "next/link";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import type { IconTileTone } from "@/components/ui/icon-tile";
import { cn } from "@/lib/utils";
import { DocumentTitle } from "./document-title";
import { PageHeaderTile } from "./page-header-tile";
import { TitleGlide } from "./title-glide";
import { PageDescriptionHint, PageDescriptionText } from "./page-description";

// Workspace actions share the same hierarchy: the blue key for the one
// primary action, outlined for the rest.
export const pillClass = "h-10 rounded-full px-5";

// The title row of every workspace screen. A section page (one the sidebar opens) shows its icon in the
// subject's pastel; a detail page shows the way back instead. The title comes next with its state and
// dates, and the screen's actions sit on the right. Section tabs go under the title so the h1 is first.
export function PageHeader({
  back,
  icon,
  tone,
  title,
  titleId,
  titleRef,
  meta,
  description,
  actions,
  tabs,
  className,
  titleClassName,
}: {
  back?: { href: string; label: string };
  /** Only for a section the sidebar does not list; the others take their sidebar icon. */
  icon?: LucideIcon;
  tone?: IconTileTone;
  title: ReactNode;
  titleId?: string;
  titleRef?: Ref<HTMLHeadingElement>;
  meta?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  className?: string;
  titleClassName?: string;
}) {
  return (
    <header
      className={cn(
        // transition-none: the duration is for the entrance only, so a theme change is not eased on the title.
        "space-y-3 transition-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-(--duration-fast)",
        className,
      )}
    >
      {typeof title === "string" && <DocumentTitle title={title} />}
      {back && (
        <Link
          href={back.href}
          className="group -mt-3 -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground transition-colors duration-(--duration-quick) outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ArrowLeft
            className="size-4 transition-transform duration-(--duration-quick) group-hover:-translate-x-0.5 motion-reduce:transition-none"
            aria-hidden
          />
          {back.label}
        </Link>
      )}
      <div className="flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          {(!back || icon) && <PageHeaderTile icon={icon} tone={tone} />}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <h1
                id={titleId}
                ref={titleRef}
                tabIndex={titleRef ? -1 : undefined}
                className={cn(
                  "text-3xl leading-tight font-extrabold text-balance outline-none [overflow-wrap:anywhere] sm:text-4xl sm:leading-tight",
                  titleClassName,
                )}
              >
                {title}
                {back && typeof title === "string" && (
                  <TitleGlide title={title} />
                )}
              </h1>
              {description && (
                <PageDescriptionHint>{description}</PageDescriptionHint>
              )}
            </div>
            {meta && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
                {meta}
              </div>
            )}
            {description && (
              <PageDescriptionText>{description}</PageDescriptionText>
            )}
          </div>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            {actions}
          </div>
        )}
      </div>
      {tabs && <div className="pt-1">{tabs}</div>}
    </header>
  );
}
