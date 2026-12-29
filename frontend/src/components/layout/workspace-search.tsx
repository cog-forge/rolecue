"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { getWorkspaceSearchItems } from "@/config/navigation";
import type { ProductRole } from "@/config/permissions";
import { cn } from "@/lib/utils";
import { useNavigationLabels } from "./navigation-labels";

function SearchPages({
  role,
  onNavigate,
}: {
  role: ProductRole;
  onNavigate: () => void;
}) {
  const t = useTranslations("common.shell.search");
  const labels = useNavigationLabels();
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState(0);
  const router = useRouter();
  const id = useId();
  const normalizedQuery = query.trim().toLowerCase();
  const items = getWorkspaceSearchItems(role)
    .map((item) => ({ ...item, label: labels.item(item.label) }))
    .filter((item) => {
      if (!normalizedQuery) return true;
      if (item.label.toLowerCase().includes(normalizedQuery)) return true;
      return (
        item.keywords?.some((kw) =>
          kw.toLowerCase().includes(normalizedQuery),
        ) ?? false
      );
    });
  return (
    <>
      <div className="relative">
        <Search
          aria-hidden
          className="absolute top-3 left-3 size-5 text-muted-foreground"
        />
        <Input
          autoFocus
          aria-label={t("label")}
          placeholder={t("placeholder")}
          role="combobox"
          aria-expanded
          aria-controls={`${id}-results`}
          aria-autocomplete="list"
          aria-activedescendant={
            items.length ? `${id}-${selection}` : undefined
          }
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelection(0);
          }}
          className="h-11 pr-3 pl-10"
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const next = items.length
                ? (selection +
                    (event.key === "ArrowDown" ? 1 : items.length - 1)) %
                  items.length
                : 0;
              setSelection(next);
              document
                .getElementById(`${id}-${next}`)
                ?.scrollIntoView({ block: "nearest" });
            }
            if (event.key === "Enter") {
              event.preventDefault();
              if (items[selection]) {
                router.push(items[selection].href);
                onNavigate();
              }
            }
          }}
        />
      </div>
      <ul
        id={`${id}-results`}
        role="listbox"
        aria-label={t("results")}
        className="max-h-[min(50dvh,360px)] space-y-1 overflow-y-auto"
      >
        {items.map((item, index) => (
          <li key={item.href} role="presentation">
            <Button
              asChild
              variant="ghost"
              className={cn(
                "h-11 w-full justify-start gap-3",
                selection === index && "bg-accent",
              )}
            >
              <Link
                id={`${id}-${index}`}
                href={item.href}
                role="option"
                aria-selected={selection === index}
                onFocus={() => setSelection(index)}
                onClick={onNavigate}
              >
                <item.icon className="size-5" aria-hidden />
                {item.label}
              </Link>
            </Button>
          </li>
        ))}
      </ul>
      {!items.length && (
        <EmptyState
          isSearch
          title={t("empty")}
          searchQuery={query}
          onClearSearch={query ? () => setQuery("") : undefined}
          variant="plain"
          className="min-h-[11rem] py-4"
        />
      )}
    </>
  );
}

export function WorkspaceSearch({
  role,
  open,
  onOpenChange,
  onNavigate,
  returnFocus,
}: {
  role: ProductRole;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: () => void;
  returnFocus: () => void;
}) {
  const t = useTranslations("common.shell.search");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="z-95 motion-reduce:animate-none"
        className="z-100 rounded-2xl motion-reduce:animate-none sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("description")}
          </DialogDescription>
        </DialogHeader>
        <SearchPages role={role} onNavigate={onNavigate} />
      </DialogContent>
    </Dialog>
  );
}
