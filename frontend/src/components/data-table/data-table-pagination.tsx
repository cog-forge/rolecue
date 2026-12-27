"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  ChevronsLeft,
  ChevronsRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
} from "@/components/ui/pagination";

export function DataTablePagination({
  offset,
  pageSize,
  total,
  disabled,
  onPageChange,
  label,
}: {
  offset: number;
  pageSize: number;
  total: number;
  disabled: boolean;
  onPageChange: (page: number) => void;
  label: string;
}) {
  const t = useTranslations("common.dataTable");
  const page = Math.floor(offset / pageSize) + 1;
  const pages = Math.ceil(total / pageSize);
  const [draft, setDraft] = useState<{ of: number; text: string } | null>(null);
  const text = draft && draft.of === page ? draft.text : String(page);
  const commit = () => {
    const n = Number(text);
    setDraft(null);
    if (
      !disabled &&
      text !== "" &&
      Number.isInteger(n) &&
      n >= 1 &&
      n <= pages &&
      n !== page
    )
      onPageChange(n);
  };
  const numbers = [...new Set([1, pages, page - 1, page, page + 1])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  // One page has nowhere to go, and the list above already says how many there are.
  if (pages <= 1 && page === 1) return null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p role="status" className="text-xs text-muted-foreground">
          {total
            ? t("results", {
                start: String(offset + 1),
                end: String(Math.min(offset + pageSize, total)),
                total: String(total),
                page: String(page),
                pages: String(pages),
              })
            : t("noResults")}
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Pagination aria-label={label} className="mx-0 w-auto">
            <PaginationContent className="flex-wrap gap-1">
              <PaginationItem>
                <Button
                  variant="outline"
                  className="group/first size-9"
                  aria-label={t("firstPage")}
                  disabled={disabled || page <= 1 || !pages}
                  onClick={() => onPageChange(1)}
                >
                  <ChevronsLeft
                    className="transition-transform duration-(--duration-quick) ease-(--ease-smooth-out) motion-safe:group-hover/first:-translate-x-0.5"
                    aria-hidden
                  />
                </Button>
              </PaginationItem>
              <PaginationItem>
                <Button
                  variant="outline"
                  className="group/prev size-9"
                  aria-label={t("previousPage")}
                  disabled={disabled || page <= 1 || !pages}
                  onClick={() => onPageChange(page - 1)}
                >
                  <ChevronLeft
                    className="transition-transform duration-(--duration-quick) ease-(--ease-smooth-out) motion-safe:group-hover/prev:-translate-x-0.5"
                    aria-hidden
                  />
                </Button>
              </PaginationItem>
              {numbers.map((number, index) => (
                <PaginationItem
                  key={number}
                  className={
                    number === page
                      ? "flex items-center gap-1"
                      : "hidden items-center gap-1 sm:flex"
                  }
                >
                  {index > 0 && number - numbers[index - 1] > 1 && (
                    <PaginationEllipsis className="hidden sm:flex" />
                  )}
                  {number === page ? (
                    <form
                      aria-label={t("goToPage")}
                      onSubmit={(event) => {
                        event.preventDefault();
                        commit();
                      }}
                    >
                      <Input
                        aria-label={t("jumpTo")}
                        aria-current="page"
                        className="size-9 [appearance:textfield] px-0 text-center font-semibold tabular-nums [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:m-0 [&::-webkit-outer-spin-button]:appearance-none"
                        type="number"
                        min={1}
                        max={Math.max(1, pages)}
                        step={1}
                        inputMode="numeric"
                        value={text}
                        disabled={disabled || !pages}
                        onChange={(event) =>
                          setDraft({ of: page, text: event.target.value })
                        }
                        onBlur={commit}
                      />
                    </form>
                  ) : (
                    <Button
                      variant="ghost"
                      className="size-9"
                      aria-label={t("page", { number: String(number) })}
                      disabled={disabled}
                      onClick={() => onPageChange(number)}
                    >
                      {number}
                    </Button>
                  )}
                </PaginationItem>
              ))}
              <PaginationItem>
                <Button
                  variant="outline"
                  className="group/next size-9"
                  aria-label={t("nextPage")}
                  disabled={disabled || page >= pages || !pages}
                  onClick={() => onPageChange(page + 1)}
                >
                  <ChevronRight
                    className="transition-transform duration-(--duration-quick) ease-(--ease-smooth-out) motion-safe:group-hover/next:translate-x-0.5"
                    aria-hidden
                  />
                </Button>
              </PaginationItem>
              <PaginationItem>
                <Button
                  variant="outline"
                  className="group/last size-9"
                  aria-label={t("lastPage")}
                  disabled={disabled || page >= pages || !pages}
                  onClick={() => onPageChange(pages)}
                >
                  <ChevronsRight
                    className="transition-transform duration-(--duration-quick) ease-(--ease-smooth-out) motion-safe:group-hover/last:translate-x-0.5"
                    aria-hidden
                  />
                </Button>
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        </div>
      </div>
    </div>
  );
}
