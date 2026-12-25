import type { ReactNode, Ref } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { DocumentTitle } from "./document-title";
import { PageDescriptionHint, PageDescriptionText } from "./page-description";

// Workspace actions share the same hierarchy: the blue key for the one
// primary action, outlined for the rest.
export const pillClass = "h-10 rounded-full px-5";

// The title row of a posting screen: a way back, the noun or object name as the h1, its state
// and dates underneath, and the screen's actions on the right. Section tabs, when a destination has
// them, sit under the title so the h1 always comes first.
export function PageHeader({
  back,
  title,
  titleRef,
  meta,
  description,
  actions,
  tabs,
  className,
  titleClassName,
}: {
  back?: { href: string; label: string };
  title: ReactNode;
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
        "space-y-3 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-200",
        className,
      )}
    >
      {typeof title === "string" && <DocumentTitle title={title} />}
      {back && (
        <Link
          href={back.href}
          className="group -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ArrowLeft
            className="size-4 transition-transform duration-150 group-hover:-translate-x-0.5 motion-reduce:transition-none"
            aria-hidden
          />
          {back.label}
        </Link>
      )}
      <div className="flex flex-col gap-x-6 gap-y-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <h1
              ref={titleRef}
              tabIndex={titleRef ? -1 : undefined}
              className={cn(
                "text-3xl leading-tight font-extrabold text-balance outline-none [overflow-wrap:anywhere] sm:text-4xl sm:leading-tight",
                titleClassName,
              )}
            >
              {title}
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
        {actions && (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
      {tabs && <div className="pt-1">{tabs}</div>}
    </header>
  );
}
