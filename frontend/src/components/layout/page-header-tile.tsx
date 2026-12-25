"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { IconTile, type IconTileTone } from "@/components/ui/icon-tile";
import type { NavigationItem } from "@/config/navigation";
import { toneOfDestination } from "@/lib/tone";

const ActiveSection = createContext<NavigationItem | undefined>(undefined);

/** Set by the workspace shell, which already knows the sidebar item the page belongs to. */
export function ActiveSectionProvider({
  item,
  children,
}: {
  item?: NavigationItem;
  children: ReactNode;
}) {
  return (
    <ActiveSection.Provider value={item}>{children}</ActiveSection.Provider>
  );
}

// The tile beside a section title repeats the icon the sidebar uses for that section, in the pastel of
// its subject. A page outside the sidebar (profile, security) names its own.
export function PageHeaderTile({
  icon,
  tone,
}: {
  icon?: LucideIcon;
  tone?: IconTileTone;
}) {
  const item = useContext(ActiveSection);
  const Icon = icon ?? item?.icon;
  if (!Icon) return null;
  return (
    <IconTile
      icon={Icon}
      tone={tone ?? (item ? toneOfDestination(item.href) : "brand")}
      size="xl"
      className="max-sm:size-11 max-sm:rounded-xl max-sm:[&>svg]:size-5"
    />
  );
}
