"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { LoadingMorph } from "@/components/ui/loading-morph";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkspaceFrame } from "@/providers/workspace-provider";
import { cn } from "@/lib/utils";

/** The interview room has no workspace around it. */
export const isRoomPath = (pathname: string) =>
  /^\/interviews\/[^/]+\/room$/.test(pathname);

/** A page that is on its way: a title row, then rows in a card. */
export function PageSkeleton({ label }: { label?: string }) {
  const t = useTranslations("common");
  return (
    <div role="status" className="w-full space-y-6">
      <span className="sr-only">{label ?? t("loadingPage")}</span>
      <div aria-hidden className="space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="size-12 rounded-2xl" />
          <Skeleton className="h-9 w-56 max-w-[60%]" />
        </div>
        <Skeleton className="h-11 w-full max-w-md rounded-full" />
        <div className="space-y-px overflow-hidden rounded-2xl bg-card p-2 shadow-card ring-1 ring-border/70">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 p-3">
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="hidden h-4 w-32 sm:block" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * The workspace frame before the account is known: the sidebar and the header stand where they will be, so the page does not
 * jump from a blank screen to a full one. It says nothing about the account, not even its role.
 */
export function ShellSkeleton({ label }: { label: string }) {
  const pathname = usePathname();
  const { collapsed } = useWorkspaceFrame();
  if (isRoomPath(pathname))
    return <LoadingMorph label={label} className="min-h-dvh" />;
  // Before the saved width is known, the width follows the same breakpoint as its default.
  const width =
    collapsed === null
      ? "w-[72px] lg:w-[264px]"
      : collapsed
        ? "w-[72px]"
        : "w-[264px]";
  const names = cn(
    "h-4 flex-1",
    collapsed === null ? "hidden lg:block" : collapsed && "hidden",
  );
  return (
    <div data-slot="shell-skeleton" className="flex min-h-dvh bg-background">
      <div
        aria-hidden
        className={cn(
          "sticky top-3 m-3 mr-0 hidden h-[calc(100dvh-24px)] shrink-0 space-y-6 rounded-3xl bg-sidebar p-3 md:block",
          width,
        )}
      >
        {[1, 1, 4, 2, 2].map((rows, group) => (
          <div key={group} className="space-y-3">
            {Array.from({ length: rows }, (_, i) => (
              <div key={i} className="flex h-8 items-center gap-3 px-2">
                <Skeleton className="size-6 shrink-0 rounded-lg" />
                <Skeleton className={names} />
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div
          aria-hidden
          className="flex min-h-14 items-center justify-between border-b border-border/60 px-5 md:px-8"
        >
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-24 rounded-full" />
        </div>
        <main className="mx-auto w-full max-w-7xl flex-1 px-5 py-8 md:px-8 md:py-10 lg:px-10">
          <PageSkeleton label={label} />
        </main>
      </div>
    </div>
  );
}
