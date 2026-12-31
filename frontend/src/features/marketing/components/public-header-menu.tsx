"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { usePublicAccountLink } from "./public-account-cta";

const itemClass = "min-h-11 px-3 text-base";

// The links of the public header where they do not fit in one row, so the header stays low while it sticks.
export function PublicHeaderMenu({
  links,
}: {
  links: { href: string; label: string; isActive: boolean }[];
}) {
  const t = useTranslations("public.header");
  const account = usePublicAccountLink();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("openNavigation")}
          title={t("openNavigation")}
          className="size-11 rounded-full border-(--rolecue-border) bg-(--rolecue-surface) text-(--rolecue-ink) shadow-none hover:border-(--rolecue-border-strong) hover:bg-(--rolecue-surface-soft) lg:hidden"
        >
          <Menu aria-hidden className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-60">
        {links.map(({ href, label, isActive }) => (
          <DropdownMenuItem
            key={href}
            asChild
            className={cn(
              itemClass,
              isActive &&
                "bg-brand-primary/10 font-semibold text-(--rolecue-brand-blue)",
            )}
          >
            <Link href={href} aria-current={isActive ? "page" : undefined}>
              {label}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator className="sm:hidden" />
        <DropdownMenuItem
          asChild
          className={cn(itemClass, "font-semibold sm:hidden")}
        >
          <Link href={account.href}>{account.label}</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
