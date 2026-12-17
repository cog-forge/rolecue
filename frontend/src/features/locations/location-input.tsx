"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { apiClient } from "@/lib/api/client";

type Props = Omit<ComponentProps<typeof Input>, "value" | "onChange"> & {
  id: string;
  userId: string;
  scope: "job-board" | "job-postings";
  value: string;
  onValueChange: (value: string) => void;
};

const envelope = z.object({ data: z.array(z.string()) });

export function LocationInput({
  id,
  userId,
  scope,
  value,
  onValueChange,
  onBlur,
  ...props
}: Props) {
  const t = useTranslations("common.locations");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [query, setQuery] = useState("");
  const term = value.trim();
  const visible = open && !!term && term.length <= 200 && !props.disabled;
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setQuery(term), 300);
    return () => clearTimeout(timer);
  }, [visible, term]);
  const { data, isPending, isError } = useQuery({
    queryKey: [scope, userId, "locations", query],
    enabled: visible && query === term,
    staleTime: 30000,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await apiClient.get<unknown>(
        "/" + scope + "/locations",
        { params: { q: query, limit: 8 }, signal },
      );
      return envelope.parse(response.data).data;
    },
  });
  const loading = term !== query || isPending;
  const items = loading ? [] : (data ?? []);
  const listId = id + "-options";
  function close() {
    setOpen(false);
    setActive(-1);
  }
  function select(label: string) {
    onValueChange(label);
    close();
  }
  return (
    <Popover
      open={visible}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <PopoverAnchor asChild>
        <Input
          {...props}
          id={id}
          value={value}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={visible}
          aria-controls={visible ? listId : undefined}
          aria-activedescendant={
            visible && items[active] ? listId + active : undefined
          }
          onFocus={() => setOpen(true)}
          onBlur={(event) => {
            close();
            onBlur?.(event);
          }}
          onChange={(event) => {
            onValueChange(event.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && visible) {
              event.preventDefault();
              close();
            }
            if (event.key === "Enter" && visible && items[active]) {
              event.preventDefault();
              select(items[active]);
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              if (!items.length) return;
              const next =
                event.key === "ArrowDown"
                  ? (active + 1) % items.length
                  : active <= 0
                    ? items.length - 1
                    : active - 1;
              setActive(next);
              document
                .getElementById(listId + next)
                ?.scrollIntoView?.({ block: "nearest" });
            }
          }}
        />
      </PopoverAnchor>
      <PopoverContent
        role="presentation"
        align="start"
        collisionPadding={12}
        className="max-h-[min(18rem,var(--radix-popover-content-available-height))] w-(--radix-popover-trigger-width) overflow-y-auto p-1"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (event.target instanceof Element && event.target.id === id)
            event.preventDefault();
        }}
      >
        <ul
          id={listId}
          role="listbox"
          aria-label={t("label")}
          aria-busy={loading}
        >
          {items.map((label, index) => (
            <li
              id={listId + index}
              key={label}
              role="option"
              aria-selected={active === index}
              className="flex min-h-11 cursor-pointer items-center rounded-sm px-3 text-sm wrap-anywhere hover:bg-accent aria-selected:bg-brand-primary/10 aria-selected:text-brand-primary-ink"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(label)}
            >
              {label}
            </li>
          ))}
        </ul>
        {!items.length && (
          <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
            {loading ? t("loading") : isError ? t("error") : t("empty")}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
