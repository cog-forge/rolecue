"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { Collapsible } from "radix-ui";
import { MOTION_SPRING } from "@/components/motion";
import {
  getActiveNavigation,
  workspaceNavigation,
  type NavigationGroup,
  type NavigationItem,
} from "@/config/navigation";
import type { ProductRole } from "@/config/permissions";
import { cn } from "@/lib/utils";
import { useNavigationLabels } from "./navigation-labels";
import {
  WorkspaceNavigationIcon,
  workspaceAnimatedIcons,
} from "./workspace-navigation-icon";
import { WorkspaceSidebarHint } from "./workspace-sidebar-hint";

export type NavigationBadges = Readonly<
  Record<string, { count: number; description: string }>
>;

type GroupId = NavigationGroup["id"];

const rowClass =
  "relative isolate flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-sidebar-foreground transition-[background-color,color,transform] duration-(--duration-quick) ease-(--ease-smooth-out) hover:bg-sidebar-accent/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-safe:active:scale-[0.98] motion-reduce:transition-none";

export function WorkspaceSidebarNavigation({
  role,
  pathname,
  collapsed,
  badges,
  onNavigate,
}: {
  role: ProductRole;
  pathname: string;
  collapsed: boolean;
  badges?: NavigationBadges;
  onNavigate: () => void;
}) {
  const t = useTranslations("common.shell");
  const navGroupId = useId();
  const labels = useNavigationLabels();
  const { overview, groups, transactions } = workspaceNavigation[role];
  const active = getActiveNavigation(role, pathname);
  const currentGroup =
    active && groups.find((group) => group.items.includes(active));
  const [disclosures, setDisclosures] = useState(() => ({
    pathname,
    open: new Set<GroupId>(groups.map((group) => group.id)),
  }));

  // Direct links and browser history should reveal the new page even if its group was closed.
  if (disclosures.pathname !== pathname) {
    const open = new Set(disclosures.open);
    if (currentGroup) open.add(currentGroup.id);
    setDisclosures({ pathname, open });
  }

  const renderItem = (item: NavigationItem, nested = false) => (
    <NavigationLink
      key={item.href}
      item={item}
      label={labels.item(item.label)}
      selected={active?.href === item.href}
      collapsed={collapsed}
      nested={nested}
      badge={badges?.[item.href]}
      onNavigate={onNavigate}
    />
  );

  return (
    <LayoutGroup id={navGroupId}>
      <nav
        aria-label={t("roleNavigation", { role })}
        className="sidebar-scroll -mr-(--sidebar-gutter) min-h-0 flex-1 space-y-2 overflow-x-hidden overflow-y-auto overscroll-contain pr-(--sidebar-gutter)"
      >
        <ul>{renderItem(overview)}</ul>
        <ul className="space-y-1">
          {groups.map((group) => (
            <li
              key={group.id}
              className={
                collapsed
                  ? "border-sidebar-border not-first:border-t not-first:pt-1"
                  : undefined
              }
            >
              {collapsed ? (
                <ul className="space-y-1">
                  {group.items.map((item) => renderItem(item))}
                </ul>
              ) : (
                <NavigationDisclosure
                  group={group}
                  label={labels.group(group.id)}
                  open={disclosures.open.has(group.id)}
                  current={currentGroup === group}
                  badges={badges}
                  onOpenChange={(open) => {
                    setDisclosures((previous) => {
                      const openGroups = new Set(previous.open);
                      if (open) openGroups.add(group.id);
                      else openGroups.delete(group.id);
                      return { ...previous, open: openGroups };
                    });
                  }}
                >
                  {group.items.map((item) => renderItem(item, true))}
                </NavigationDisclosure>
              )}
            </li>
          ))}
        </ul>
        {transactions && (
          <ul className="border-t border-sidebar-border pt-2">
            {renderItem(transactions)}
          </ul>
        )}
      </nav>
    </LayoutGroup>
  );
}

function NavigationDisclosure({
  group,
  label,
  open,
  current,
  badges,
  onOpenChange,
  children,
}: {
  group: NavigationGroup;
  label: string;
  open: boolean;
  current: boolean;
  badges?: NavigationBadges;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const badgeId = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const groupBadges = open
    ? []
    : group.items.flatMap((item) => {
        const badge = badges?.[item.href];
        return badge && badge.count > 0 ? [badge] : [];
      });
  const count = groupBadges.reduce((sum, badge) => sum + badge.count, 0);
  const description = groupBadges.map((badge) => badge.description).join(", ");

  return (
    <Collapsible.Root open={open} onOpenChange={onOpenChange}>
      <WorkspaceSidebarHint label={description} enabled={count > 0}>
        <Collapsible.Trigger
          aria-label={
            count > 0 ? `${label} ${count > 99 ? "99+" : count}` : label
          }
          aria-current={current && !open ? true : undefined}
          aria-describedby={count ? badgeId : undefined}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className={cn(
            rowClass,
            "group cursor-pointer text-left font-semibold",
            (current || open) && "bg-sidebar-accent/55",
          )}
        >
          <span
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-lg",
              current && !open && "bg-workspace-accent text-white",
            )}
          >
            <WorkspaceNavigationIcon
              icon={group.icon}
              animatedIcon={workspaceAnimatedIcons.get(group.icon)}
              animate={hovered || focused}
            />
          </span>
          <span className="min-w-0 flex-1 wrap-break-word">{label}</span>
          {count > 0 && (
            <NavigationBadge
              id={badgeId}
              count={count}
              description={description}
            />
          )}
          <ChevronRight
            aria-hidden
            className="mr-1 size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-fast) group-aria-expanded:rotate-90 motion-reduce:transition-none"
          />
        </Collapsible.Trigger>
      </WorkspaceSidebarHint>
      <Collapsible.Content>
        <ul className="mt-1 ml-6 space-y-1 border-l border-sidebar-border pl-2 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
          {children}
        </ul>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

function NavigationLink({
  item,
  label,
  selected,
  collapsed,
  nested,
  badge,
  onNavigate,
}: {
  item: NavigationItem;
  label: string;
  selected: boolean;
  collapsed: boolean;
  nested: boolean;
  badge?: NavigationBadges[string];
  onNavigate: () => void;
}) {
  const badgeId = useId();
  const reducedMotion = useReducedMotion();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const visibleBadge = badge && badge.count > 0 ? badge : undefined;
  const hint = visibleBadge
    ? collapsed
      ? `${label} · ${visibleBadge.description}`
      : visibleBadge.description
    : label;

  return (
    <li>
      <WorkspaceSidebarHint label={hint} enabled={collapsed || !!visibleBadge}>
        <Link
          href={item.href}
          aria-label={
            visibleBadge
              ? `${label} ${visibleBadge.count > 99 ? "99+" : visibleBadge.count}`
              : label
          }
          aria-describedby={visibleBadge ? badgeId : undefined}
          aria-current={selected ? "page" : undefined}
          onClick={onNavigate}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          className={cn(
            rowClass,
            "font-medium text-muted-foreground",
            nested && "gap-2 pl-1",
            collapsed && "justify-center px-0",
            selected &&
              "font-semibold text-brand-primary-ink hover:bg-transparent",
            selected && collapsed && "bg-transparent",
          )}
        >
          {selected && !collapsed && (
            <motion.span
              aria-hidden="true"
              layoutId="sidebar-active-pill"
              transition={reducedMotion ? { duration: 0 } : MOTION_SPRING}
              className="sidebar-notch pointer-events-none -z-10"
            />
          )}
          <span
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-lg transition-colors duration-(--duration-quick)",
              selected &&
                "rounded-full bg-workspace-accent text-white shadow-xs",
            )}
          >
            <WorkspaceNavigationIcon
              icon={item.icon}
              animatedIcon={workspaceAnimatedIcons.get(item.icon)}
              animate={hovered || focused}
            />
          </span>
          {!collapsed && (
            <span className="min-w-0 flex-1 wrap-break-word">{label}</span>
          )}
          {/* A real space between label and count so the visible text reads "Label 3" (WCAG 2.5.3); flex layout drops it visually. */}
          {visibleBadge && !collapsed && " "}
          {visibleBadge && (
            <NavigationBadge
              id={badgeId}
              count={visibleBadge.count}
              description={visibleBadge.description}
              className={collapsed ? "absolute top-0 right-0" : undefined}
            />
          )}
        </Link>
      </WorkspaceSidebarHint>
    </li>
  );
}

function NavigationBadge({
  id,
  count,
  description,
  className,
}: {
  id: string;
  count: number;
  description: string;
  className?: string;
}) {
  return (
    <>
      {/* hidden, not sr-only: aria-describedby still reads it, and it is not counted as visible label text. */}
      <span id={id} hidden>
        {description}
      </span>
      <span
        aria-hidden
        className={cn(
          "min-w-5 shrink-0 rounded-full bg-red-100 px-1.5 text-center text-[10px] leading-5 font-semibold tabular-nums text-red-700 dark:bg-red-500/20 dark:text-red-200",
          className,
        )}
      >
        {count > 99 ? "99+" : count}
      </span>
    </>
  );
}
