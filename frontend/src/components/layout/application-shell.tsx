"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { ChevronRight, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { getActiveNavigation, getActiveSectionTab } from "@/config/navigation";
import { useWorkspacePreferences } from "@/providers/workspace-provider";
import {
  WorkspaceSidebar,
  type WorkspaceAccountActions,
  type WorkspaceUser,
} from "./workspace-sidebar";
import { LanguageSwitcher } from "./language-switcher";
import { WorkspaceSearch } from "./workspace-search";
import { useNavigationLabels } from "./navigation-labels";
import { cn } from "@/lib/utils";
import { MotionPresenceSwap, PageTransition } from "@/components/motion";
import type { NavigationBadges } from "./workspace-sidebar-navigation";
import { BackToTop } from "./back-to-top";

export function ApplicationShell({
  children,
  user,
  headerActions,
  navigationBadges,
  ...actions
}: {
  children: React.ReactNode;
  user: WorkspaceUser;
  // Account-level controls (the coin balance) shown on every page, right of the breadcrumb.
  headerActions?: React.ReactNode;
  navigationBadges?: NavigationBadges;
} & WorkspaceAccountActions) {
  const common = useTranslations("common");
  const t = useTranslations("common.shell");
  const labels = useNavigationLabels();
  const preferences = useWorkspacePreferences();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchOrigin = useRef<HTMLElement | null>(null);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const openSearch = () => {
    searchOrigin.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setSearchOpen(true);
  };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
        return;
      const target = event.target;
      if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (searchOpen) setSearchOpen(false);
        else openSearch();
      }
      if (
        event.key.toLowerCase() === "b" &&
        !(
          target instanceof HTMLElement &&
          (target.isContentEditable ||
            /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
        )
      ) {
        event.preventDefault();
        if (preferences.mobile) setDrawerOpen((open) => !open);
        else preferences.toggleCollapsed();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [preferences, searchOpen]);
  useEffect(() => {
    const breakpoint = window.matchMedia("(min-width: 768px)");
    const closeDrawer = () => {
      if (breakpoint.matches) setDrawerOpen(false);
    };
    breakpoint.addEventListener("change", closeDrawer);
    return () => breakpoint.removeEventListener("change", closeDrawer);
  }, []);
  const closeNavigation = () => {
    setDrawerOpen(false);
    setSearchOpen(false);
  };
  if (!preferences.ready)
    return (
      <div role="status" className="p-6">
        <span className="sr-only">{t("preparing")}</span>
        <Skeleton className="h-24 w-full" />
      </div>
    );
  // Runtime keeps session protection, but leaves workspace chrome behind.
  if (/^\/interviews\/[^/]+\/room$/.test(pathname))
    return (
      <main id="main-content" className="min-h-dvh p-6">
        {children}
      </main>
    );
  const activeItem = getActiveNavigation(user.role, pathname);
  const pageLabel = activeItem
    ? labels.item(activeItem.label)
    : pathname === "/profile"
      ? t("pageProfile")
      : pathname === "/settings"
        ? t("pageSecurity")
        : t("pageDefault");
  // The header names where you are (page, then its section tab) and nothing else: the role and
  // workspace are already in the sidebar, and the page itself carries the h1.
  const activeSection = activeItem ? getActiveSectionTab(pathname) : undefined;
  const sectionLabel = activeSection
    ? t(`sections.${activeSection.tab.key}`)
    : undefined;
  return (
    <TooltipProvider delayDuration={150}>
      <a
        href="#main-content"
        className="sr-only z-100 rounded-lg bg-primary px-4 py-3 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {common("skipToContent")}
      </a>
      <div
        data-slot="workspace-shell"
        className="flex min-h-dvh bg-white dark:bg-background"
      >
        {!preferences.mobile && (
          <aside
            aria-label={t("sidebarLabel")}
            className={cn(
              "sticky top-3 m-3 mr-0 h-[calc(100dvh-24px)] shrink-0 rounded-3xl border bg-sidebar text-sidebar-foreground shadow-sm transition-[width] duration-550 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none",
              preferences.collapsed ? "w-[72px]" : "w-[264px]",
            )}
          >
            <WorkspaceSidebar
              user={user}
              navigationBadges={navigationBadges}
              collapsed={preferences.collapsed}
              onToggle={preferences.toggleCollapsed}
              onSearch={openSearch}
              onNavigate={closeNavigation}
              {...actions}
            />
          </aside>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Stays on screen while the page scrolls, so where you are, the coin balance and the
              language stay in reach. z-30 keeps it over in-page sticky bars (z-10/z-20) and under
              overlays (z-50 and up); globals.css offsets other sticky parts by its height. */}
          <header
            data-slot="workspace-header"
            className="sticky top-0 z-30 flex h-[var(--workspace-header-height,3.5rem)] items-center gap-3 border-b border-border/60 bg-white px-5 md:px-8 dark:bg-background"
          >
            {preferences.mobile && (
              <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
                <SheetTrigger asChild>
                  <Button
                    ref={mobileTrigger}
                    variant="ghost"
                    className="size-11"
                    aria-label={t("openNavigation")}
                  >
                    <Menu className="size-5" aria-hidden />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="z-90 w-[min(320px,calc(100vw-32px))]! gap-0 p-0 [&>[data-slot=sheet-close]]:size-11"
                >
                  <SheetTitle className="sr-only">
                    {t("navigationTitle")}
                  </SheetTitle>
                  <SheetDescription className="sr-only">
                    {t("navigationDescription", { role: user.role })}
                  </SheetDescription>
                  <WorkspaceSidebar
                    user={user}
                    navigationBadges={navigationBadges}
                    collapsed={false}
                    onSearch={openSearch}
                    onNavigate={closeNavigation}
                    {...actions}
                  />
                </SheetContent>
              </Sheet>
            )}
            <nav aria-label={t("breadcrumb")} className="min-w-0">
              <MotionPresenceSwap
                swapKey={`${pageLabel}/${sectionLabel ?? ""}`}
                y={3}
              >
                <ol className="flex min-w-0 items-center gap-1.5 text-sm">
                  <li className="min-w-0">
                    {sectionLabel && activeItem ? (
                      <Link
                        href={activeItem.href}
                        className="block truncate rounded-sm text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {pageLabel}
                      </Link>
                    ) : (
                      <span
                        aria-current="page"
                        className="block truncate font-semibold"
                      >
                        {pageLabel}
                      </span>
                    )}
                  </li>
                  {sectionLabel && (
                    <>
                      <li aria-hidden className="text-muted-foreground/70">
                        <ChevronRight className="size-3.5" />
                      </li>
                      <li className="min-w-0">
                        <span
                          aria-current="page"
                          className="block truncate font-semibold"
                        >
                          {sectionLabel}
                        </span>
                      </li>
                    </>
                  )}
                </ol>
              </MotionPresenceSwap>
            </nav>
            <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
              {headerActions}
              <LanguageSwitcher />
            </div>
          </header>
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-5 py-8 outline-none md:px-8 md:py-10 lg:px-10"
          >
            <PageTransition routeKey={pathname} className="space-y-6">
              {children}
            </PageTransition>
          </main>
        </div>
      </div>
      <BackToTop />
      <WorkspaceSearch
        role={user.role}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onNavigate={closeNavigation}
        returnFocus={() => {
          if (searchOrigin.current?.isConnected) searchOrigin.current.focus();
          else mobileTrigger.current?.focus();
        }}
      />
    </TooltipProvider>
  );
}
