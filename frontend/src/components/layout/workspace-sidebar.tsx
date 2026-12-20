"use client";

import { useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ChevronsUpDown,
  LogOut,
  Moon,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Shield,
  Sun,
  UserRound,
} from "lucide-react";
import { UserAvatar } from "@/components/account/user-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RoleCueMark } from "@/components/brand/rolecue-mark";
import { workspaceHome } from "@/config/navigation";
import { routes } from "@/config/routes";
import type { ProductRole } from "@/config/permissions";
import { useWorkspacePreferences } from "@/providers/workspace-provider";
import { cn } from "@/lib/utils";
import {
  WorkspaceSidebarNavigation,
  type NavigationBadges,
} from "./workspace-sidebar-navigation";
import { WorkspaceSidebarHint } from "./workspace-sidebar-hint";

export type WorkspaceUser = {
  id: string;
  full_name: string;
  image?: string | null;
  email: string;
  role: ProductRole;
};
export type WorkspaceAccountActions = {
  onSignOut: () => Promise<void>;
  signingOut: boolean;
  signOutError: boolean;
};

export function WorkspaceSidebar({
  user,
  collapsed,
  onToggle,
  onSearch,
  onNavigate,
  onSignOut,
  signingOut,
  signOutError,
  footer,
  navigationBadges,
}: {
  footer?: React.ReactNode;
  navigationBadges?: NavigationBadges;
  user: WorkspaceUser;
  collapsed: boolean;
  onToggle?: () => void;
  onSearch: () => void;
  onNavigate: () => void;
} & WorkspaceAccountActions) {
  const t = useTranslations("common.shell");
  const isMac = useIsMac();
  const pathname = usePathname();
  const preferences = useWorkspacePreferences();
  const accountTrigger = useRef<HTMLButtonElement>(null);
  const labelClass = cn(
    "min-w-0 transition-opacity duration-200 motion-reduce:transition-none",
    collapsed
      ? "pointer-events-none absolute left-14 whitespace-nowrap opacity-0"
      : "wrap-break-word",
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3">
      <div
        className={cn(
          "flex min-h-12 shrink-0 items-center",
          collapsed ? "justify-center" : "gap-2",
        )}
      >
        {collapsed && onToggle ? (
          <WorkspaceSidebarHint label={t("expandSidebar")} enabled>
            <Button
              variant="ghost"
              className="group relative size-12 rounded-xl"
              aria-label={t("expandSidebar")}
              aria-expanded={false}
              onClick={onToggle}
            >
              <RoleCueMark className="size-8 object-contain transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0 motion-reduce:transition-none" />
              <PanelLeftOpen
                className="absolute size-5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
                aria-hidden
              />
            </Button>
          </WorkspaceSidebarHint>
        ) : (
          <>
            <Link
              href={workspaceHome(user.role)}
              onClick={onNavigate}
              className="group/brand flex min-w-0 flex-1 items-center gap-2 rounded-xl transition-transform duration-(--duration-quick) ease-(--ease-smooth-out) focus-visible:outline-2 focus-visible:outline-ring motion-safe:active:scale-[0.98]"
            >
              <RoleCueMark className="size-10 shrink-0 object-contain transition-transform duration-200 ease-(--ease-smooth-out) motion-safe:group-hover/brand:scale-105" />
              <span className="min-w-0">
                <span className="block text-lg font-bold tracking-tight">
                  RoleCue
                </span>
                <span className="block text-xs wrap-break-word text-muted-foreground">
                  {t("workspaceOf", { role: user.role })}
                </span>
              </span>
            </Link>
            {onToggle && (
              <Button
                variant="ghost"
                className="size-11 shrink-0 rounded-xl"
                onClick={onToggle}
                aria-label={t("collapseSidebar")}
                aria-expanded
              >
                <PanelLeftClose className="size-5" aria-hidden />
              </Button>
            )}
          </>
        )}
      </div>

      <WorkspaceSidebarHint label={t("searchPages")} enabled={collapsed}>
        <Button
          variant="secondary"
          onClick={onSearch}
          aria-label={t("searchPages")}
          aria-keyshortcuts="Meta+K Control+K"
          className={cn(
            "relative h-11 w-full min-w-0 shrink-0 justify-start gap-2 overflow-hidden rounded-xl px-3 text-muted-foreground",
            collapsed && "justify-center px-0",
          )}
        >
          <Search className="size-5 shrink-0" aria-hidden />
          <span
            className={cn(
              labelClass,
              !collapsed && "flex-1 truncate whitespace-nowrap text-left",
            )}
          >
            {t("searchPages")}
          </span>
          {!collapsed && (
            <kbd aria-hidden className={keyCapClass}>
              {isMac ? "⌘" : "Ctrl"}
              <span>K</span>
            </kbd>
          )}
        </Button>
      </WorkspaceSidebarHint>

      <WorkspaceSidebarNavigation
        key={user.role}
        role={user.role}
        pathname={pathname}
        collapsed={collapsed}
        badges={navigationBadges}
        onNavigate={onNavigate}
      />

      {footer && (
        <div className="mt-1 shrink-0 border-t border-foreground/15 pt-3.5">
          {footer}
        </div>
      )}
      <div className="shrink-0 space-y-1 border-t border-sidebar-border pt-2">
        <DropdownMenu>
          <WorkspaceSidebarHint
            label={user.full_name || t("account.fallbackName")}
            enabled={collapsed}
          >
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                ref={accountTrigger}
                aria-label={
                  collapsed
                    ? t("account.open")
                    : `${user.full_name || t("account.fallbackName")} ${t(`roles.${user.role}`)}. ${t("account.open")}`
                }
                className={cn(
                  "h-14 w-full justify-start gap-2 rounded-xl px-1",
                  collapsed && "justify-center px-0",
                )}
              >
                <UserAvatar
                  id={user.id}
                  name={user.full_name}
                  image={user.image}
                />
                {!collapsed && (
                  <>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-sm font-semibold">
                        {user.full_name || t("account.fallbackName")}
                      </span>{" "}
                      <span className="block text-xs text-muted-foreground">
                        {t(`roles.${user.role}`)}
                      </span>
                    </span>
                    <ChevronsUpDown
                      className="size-4 text-muted-foreground"
                      aria-hidden
                    />
                  </>
                )}
              </Button>
            </DropdownMenuTrigger>
          </WorkspaceSidebarHint>
          <DropdownMenuContent
            side={collapsed ? "right" : "top"}
            align="start"
            sideOffset={12}
            className="z-100 w-64 rounded-2xl p-1.5 motion-reduce:animate-none"
          >
            <DropdownMenuLabel className="px-3 py-2">
              <span className="block truncate font-semibold">
                {user.full_name || t("account.fallbackName")}
              </span>
              <span className="block truncate text-xs font-normal text-muted-foreground">
                {user.email}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild className="min-h-11 gap-3 px-3">
                <Link
                  href={routes.profile}
                  onClick={onNavigate}
                  aria-current={
                    pathname === routes.profile ? "page" : undefined
                  }
                >
                  <UserRound aria-hidden />
                  {t("account.profile")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild className="min-h-11 gap-3 px-3">
                <Link
                  href={routes.settings}
                  onClick={onNavigate}
                  aria-current={
                    pathname === routes.settings ? "page" : undefined
                  }
                >
                  <Shield aria-hidden />
                  {t("account.security")}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <div className="flex min-h-12 items-center justify-between gap-3 px-3 py-1.5">
              <DropdownMenuLabel className="p-0 text-xs text-muted-foreground">
                {t("account.appearance")}
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={preferences.theme}
                aria-label={t("account.colorTheme")}
                className="flex items-center rounded-full border bg-muted/50 p-0.5"
              >
                {(
                  [
                    {
                      value: "light",
                      label: t("account.themeLight"),
                      icon: Sun,
                    },
                    {
                      value: "system",
                      label: t("account.themeSystem"),
                      icon: Monitor,
                    },
                    {
                      value: "dark",
                      label: t("account.themeDark"),
                      icon: Moon,
                    },
                  ] as const
                ).map(({ value, label, icon: Icon }) => (
                  <DropdownMenuRadioItem
                    key={value}
                    value={value}
                    aria-label={label}
                    title={label}
                    className="size-8 justify-center rounded-full p-0 text-muted-foreground transition-colors data-[state=checked]:bg-background data-[state=checked]:text-foreground data-[state=checked]:shadow-sm focus-visible:ring-2 focus-visible:ring-ring [&_[data-slot=dropdown-menu-radio-item-indicator]]:hidden"
                    onSelect={() => {
                      if (accountTrigger.current)
                        void preferences.setTheme(
                          value,
                          accountTrigger.current,
                        );
                    }}
                  >
                    <Icon aria-hidden />
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              className="min-h-11 gap-3 px-3"
              disabled={signingOut}
              onSelect={(event) => {
                event.preventDefault();
                void onSignOut();
              }}
            >
              <LogOut aria-hidden />
              {signingOut ? t("account.signingOut") : t("account.signOut")}
            </DropdownMenuItem>
            {signOutError && (
              <p role="alert" className="px-3 py-2 text-xs text-destructive">
                {t("account.signOutFailed")}
              </p>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

// One shortcut, the one this device uses, in a single fixed-height key cap so no glyph touches the edge.
const keyCapClass =
  "ml-auto inline-flex h-5 shrink-0 items-center gap-1 rounded-md border border-border bg-background px-1.5 font-sans text-[11px] leading-none font-medium text-muted-foreground shadow-xs";
const noSubscribe = () => () => {};
function useIsMac() {
  return useSyncExternalStore(
    noSubscribe,
    () => /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent),
    () => false,
  );
}
