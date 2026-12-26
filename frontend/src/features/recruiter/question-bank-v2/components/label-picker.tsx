"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Check, Plus } from "lucide-react";
import { gooeyToast } from "@/components/ui/goey-toaster";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { invalidateQuestionBankCaches } from "../api/invalidate";
import { createLabel, listLabels, qbankKeys } from "../api/qbank2";
import type { LabelRef } from "../api/types";
import { dotClass } from "../utils/colors";
import { cn } from "@/lib/utils";

// Jira-style label picker: search, toggle, and "Create label" without leaving the field.
export function LabelPicker({
  value,
  onChange,
  disabled,
  children,
}: {
  value: LabelRef[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("qbank.labels");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const labels = useQuery({
    queryKey: qbankKeys.labels(user.id),
    queryFn: () => listLabels(),
    enabled: open,
    staleTime: 5 * 60_000,
  });
  const selected = new Set(value.map((l) => l.id));
  const trimmed = search.trim();
  const exists = (labels.data ?? []).some(
    (l) =>
      l.name.toLowerCase() === trimmed.toLowerCase() ||
      l.slug === trimmed.toLowerCase(),
  );

  const create = useMutation({
    mutationFn: () => createLabel({ name: trimmed }),
    onSuccess: async (label) => {
      await invalidateQuestionBankCaches(cache, user.id, "items");
      onChange([...value.map((l) => l.id), label.id]);
      setSearch("");
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        {children}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <Command shouldFilter={false}>
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder={t("searchPlaceholder")}
            maxLength={32}
          />
          <CommandList>
            <CommandEmpty>{t("none")}</CommandEmpty>
            <CommandGroup>
              {(labels.data ?? [])
                .filter(
                  (l) =>
                    !trimmed ||
                    l.name.toLowerCase().includes(trimmed.toLowerCase()),
                )
                .map((l) => (
                  <CommandItem
                    key={l.id}
                    value={l.id}
                    onSelect={() => toggle(l.id)}
                  >
                    <span
                      className={cn("size-2.5 rounded-full", dotClass(l.color))}
                      aria-hidden
                    />
                    <span className="flex-1 truncate">{l.name}</span>
                    {selected.has(l.id) && (
                      <Check className="size-4" aria-hidden />
                    )}
                  </CommandItem>
                ))}
              {trimmed && !exists && (
                <CommandItem
                  value="__create__"
                  onSelect={() => create.mutate()}
                  disabled={create.isPending}
                >
                  <Plus className="size-4" aria-hidden />
                  {t("create", { name: trimmed })}
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
