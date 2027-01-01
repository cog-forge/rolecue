"use client";

import { useAtLimit } from "./usage-banner";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { gooeyToast } from "@/components/ui/goey-toaster";
import { Bookmark, Plus, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionUser } from "@/features/auth/components/session-gate";
import { useApiErrorMessage } from "@/lib/i18n/use-api-error-message";
import { cn } from "@/lib/utils";
import {
  createSavedFilter,
  deleteSavedFilter,
  listSavedFilters,
  qbankKeys,
  updateSavedFilter,
} from "../api/qbank2";
import type { FilterNode, SavedFilter, SortSpec } from "../api/types";
import type { ColumnKey } from "../utils/columns";

type Props = {
  filter: FilterNode;
  sort?: SortSpec;
  columns: ColumnKey[];
  onApply: (saved: SavedFilter) => void;
};

export function SavedFiltersMenu({ filter, sort, columns, onApply }: Props) {
  const t = useTranslations("qbank.savedFilters");
  const cap = useAtLimit("qbank.max_saved_filters");
  const tList = useTranslations("qbank.list");
  const tFilters = useTranslations("qbank.filters");
  const user = useSessionUser();
  const cache = useQueryClient();
  const errorMessage = useApiErrorMessage();

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const savedQuery = useQuery({
    queryKey: qbankKeys.saved(user.id),
    queryFn: listSavedFilters,
    staleTime: 60_000,
    enabled: open,
  });

  const sorted = useMemo(() => {
    const list = savedQuery.data ?? [];
    return [...list].sort((a, b) => {
      if (a.is_starred !== b.is_starred) return a.is_starred ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [savedQuery.data]);

  const create = useMutation({
    mutationFn: () =>
      createSavedFilter({
        name: name.trim(),
        filter,
        sort: sort ? [sort] : undefined,
        columns,
      }),
    onSuccess: () => {
      setName("");
      void cache.invalidateQueries({ queryKey: qbankKeys.saved(user.id) });
      gooeyToast.success(tList("savedFilterCreated"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const toggleStar = useMutation({
    mutationFn: (sf: SavedFilter) =>
      updateSavedFilter(sf.id, { is_starred: !sf.is_starred }),
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: qbankKeys.saved(user.id) });
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteSavedFilter(id),
    onSuccess: () => {
      setConfirmDeleteId(null);
      void cache.invalidateQueries({ queryKey: qbankKeys.saved(user.id) });
      gooeyToast.success(t("deleted"));
    },
    onError: (e) => gooeyToast.error(errorMessage(e)),
  });

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setConfirmDeleteId(null);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="cursor-pointer gap-1.5"
        >
          <Bookmark className="size-4" aria-hidden />
          {t("trigger")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3 p-3">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold">{t("title")}</p>
          <p className="text-xs text-muted-foreground">{t("description")}</p>
        </div>

        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create.mutate();
          }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={tFilters("filterName")}
            aria-label={tFilters("filterName")}
            maxLength={60}
            className="h-8 text-xs"
          />
          <Button
            type="submit"
            size="sm"
            className="h-8 shrink-0 cursor-pointer gap-1 bg-brand-primary text-brand-primary-foreground hover:bg-brand-primary/90"
            disabled={!name.trim() || create.isPending || cap.full}
          >
            <Plus className="size-3.5" aria-hidden />
            {tFilters("saveFilter")}
          </Button>
        </form>

        <div className="max-h-60 overflow-y-auto">
          {savedQuery.isLoading ? (
            <div className="space-y-1.5" aria-busy>
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : savedQuery.isError ? (
            <ErrorState
              variant="compact"
              description={errorMessage(savedQuery.error, t("loadFailed"))}
              onRetry={() => void savedQuery.refetch()}
            />
          ) : sorted.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
              {t("empty")}
            </p>
          ) : (
            <ul className="space-y-1" aria-label={t("title")}>
              {sorted.map((sf) => (
                <li
                  key={sf.id}
                  className="flex items-center gap-1 rounded-md px-1 py-0.5 transition-colors hover:bg-muted/60"
                >
                  {confirmDeleteId === sf.id ? (
                    <div className="flex w-full items-center justify-between gap-2 px-1 py-1">
                      <span className="truncate text-xs font-medium text-tone-rose">
                        {t("deleteConfirmPrompt", { name: sf.name })}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 cursor-pointer px-2 text-xs"
                          disabled={remove.isPending}
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          {t("cancel")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          className="h-6 cursor-pointer bg-tone-rose px-2 text-xs text-background shadow-none hover:bg-tone-rose/90"
                          disabled={remove.isPending}
                          onClick={() => remove.mutate(sf.id)}
                        >
                          {t("delete")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="min-w-0 flex-1 cursor-pointer truncate rounded px-1.5 py-1 text-left text-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        title={sf.name}
                        onClick={() => {
                          onApply(sf);
                          setOpen(false);
                        }}
                      >
                        {sf.name}
                      </button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        className="size-7 shrink-0 cursor-pointer"
                        aria-label={
                          sf.is_starred
                            ? t("unstar", { name: sf.name })
                            : t("star", { name: sf.name })
                        }
                        aria-pressed={sf.is_starred}
                        disabled={toggleStar.isPending}
                        onClick={() => toggleStar.mutate(sf)}
                      >
                        <Star
                          className={cn(
                            "size-3.5",
                            sf.is_starred
                              ? "fill-tone-sun text-tone-sun"
                              : "text-muted-foreground",
                          )}
                          aria-hidden
                        />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        className="size-7 shrink-0 cursor-pointer text-muted-foreground hover:bg-tone-rose-soft hover:text-tone-rose"
                        aria-label={t("deleteAria", { name: sf.name })}
                        onClick={() => setConfirmDeleteId(sf.id)}
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
